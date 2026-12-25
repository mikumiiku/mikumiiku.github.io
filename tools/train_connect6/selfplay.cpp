// Connect6 (19x19) 16-Thread Self-Play Generator & Arena Evaluator
// Loads GPU-trained (PyTorch CUDA) ResNet + Pattern NNUE weights from weights.bin
// Compile: g++ -O3 -march=native -std=c++17 -pthread selfplay.cpp -o selfplay.exe

#include <algorithm>
#include <array>
#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <iostream>
#include <random>
#include <string>
#include <thread>
#include <unordered_map>
#include <vector>

static constexpr int N = 19;
static constexpr int SIZE = N * N; // 361
static constexpr int NUM_WIN = 924;
static constexpr int DX[4] = {1, 0, 1, 1};
static constexpr int DY[4] = {0, 1, 1, -1};

static constexpr int RAW_VAL_PATS = 63 * 9; // 567
static int VAL_CANON_MAP[RAW_VAL_PATS];
static int NUM_VAL_PATS = 0; // 306

// NNUE dimensions
static constexpr int VH = 48;
static constexpr int V_IN = VH * 2 + 16; // 112
static constexpr int V_H1 = 64;
static constexpr int V_H2 = 32;

// 2D Depthwise-Separable ResNet dimensions
static constexpr int C_IN = 5;
static constexpr int C_CH = 32;
static constexpr int C_BLOCKS = 4;

struct Window {
    int cells[6];
    int left, right, dir;
};

static Window WINDOWS[NUM_WIN];
static std::vector<int> CELL_WINDOWS[SIZE];
static uint64_t ZOBRIST[SIZE][3];
static uint64_t ZOBRIST_TURN[3];

static void init_tables() {
    std::vector<int> seen(RAW_VAL_PATS, -1);
    NUM_VAL_PATS = 0;
    for (int core = 1; core < 64; ++core) {
        for (int l = 0; l < 3; ++l) {
            for (int r = 0; r < 3; ++r) {
                int raw = (core - 1) * 9 + l * 3 + r;
                if (seen[raw] != -1) continue;
                int rcore = 0;
                for (int b = 0; b < 6; ++b) if (core & (1 << b)) rcore |= (1 << (5 - b));
                int rraw = (rcore - 1) * 9 + r * 3 + l;
                int id = NUM_VAL_PATS++;
                seen[raw] = id;
                seen[rraw] = id;
            }
        }
    }
    for (int i = 0; i < RAW_VAL_PATS; ++i) VAL_CANON_MAP[i] = seen[i];

    int widx = 0;
    for (int d = 0; d < 4; ++d) {
        int dx = DX[d], dy = DY[d];
        for (int y = 0; y < N; ++y) {
            for (int x = 0; x < N; ++x) {
                int ex = x + 5 * dx, ey = y + 5 * dy;
                if (ex < 0 || ex >= N || ey < 0 || ey >= N) continue;
                Window& w = WINDOWS[widx];
                w.dir = d;
                for (int k = 0; k < 6; ++k) {
                    int c = (y + k * dy) * N + (x + k * dx);
                    w.cells[k] = c;
                    CELL_WINDOWS[c].push_back(widx);
                }
                int lx = x - dx, ly = y - dy;
                w.left = (lx >= 0 && lx < N && ly >= 0 && ly < N) ? (ly * N + lx) : -1;
                int rx = x + 6 * dx, ry = y + 6 * dy;
                w.right = (rx >= 0 && rx < N && ry >= 0 && ry < N) ? (ry * N + rx) : -1;
                ++widx;
            }
        }
    }
    std::mt19937_64 rng(0xC06E6C761919ULL);
    for (int i = 0; i < SIZE; ++i)
        for (int c = 0; c < 3; ++c) ZOBRIST[i][c] = rng();
    for (int c = 0; c < 3; ++c) ZOBRIST_TURN[c] = rng();
}

struct Board {
    uint8_t b[SIZE];
    int moveCount;
    uint64_t hash;
    Board() { reset(); }
    void reset() { std::memset(b, 0, sizeof(b)); moveCount = 0; hash = 0; }
    inline int turn() const {
        if (moveCount == 0) return 1;
        return (((moveCount + 1) / 2) % 2 == 1) ? 2 : 1;
    }
    inline int stonesLeft() const {
        if (moveCount == 0) return 1;
        return (moveCount % 2 == 1) ? 2 : 1;
    }
    inline void place(int pos, int color) { b[pos] = (uint8_t)color; hash ^= ZOBRIST[pos][color]; moveCount++; }
    inline void unplace(int pos, int color) { b[pos] = 0; hash ^= ZOBRIST[pos][color]; moveCount--; }
    bool checkWinAt(int pos) const {
        uint8_t c = b[pos];
        if (!c) return false;
        int x = pos % N, y = pos / N;
        for (int d = 0; d < 4; ++d) {
            int cnt = 1;
            for (int s = -1; s <= 1; s += 2) {
                int xx = x + DX[d] * s, yy = y + DY[d] * s;
                while (xx >= 0 && xx < N && yy >= 0 && yy < N && b[yy * N + xx] == c) {
                    cnt++; xx += DX[d] * s; yy += DY[d] * s;
                }
            }
            if (cnt >= 6) return true;
        }
        return false;
    }
};

struct ThreatInfo {
    int level = 0;
    std::vector<int> singleBlocks;
    std::vector<std::pair<int, int>> pairs;
};

static ThreatInfo analyzeThreats(const Board& bd, int attacker) {
    ThreatInfo res;
    int threatWins[64], nW = 0;
    for (int w = 0; w < NUM_WIN; ++w) {
        const Window& win = WINDOWS[w];
        int cnt = 0, blocked = 0;
        for (int k = 0; k < 6; ++k) {
            uint8_t v = bd.b[win.cells[k]];
            if (v == attacker) cnt++;
            else if (v != 0) { blocked = 1; break; }
        }
        if (!blocked && cnt >= 4 && nW < 64) threatWins[nW++] = w;
    }
    if (nW == 0) { res.level = 0; return res; }
    uint8_t hit[SIZE]; std::memset(hit, 0, sizeof(hit));
    int cand[128], nC = 0;
    for (int i = 0; i < nW; ++i) {
        const Window& win = WINDOWS[threatWins[i]];
        for (int k = 0; k < 6; ++k) {
            int c = win.cells[k];
            if (bd.b[c] == 0) {
                if (hit[c] == 0 && nC < 128) cand[nC++] = c;
                hit[c]++;
            }
        }
    }
    for (int i = 0; i < nC; ++i) if (hit[cand[i]] == nW) res.singleBlocks.push_back(cand[i]);
    if (!res.singleBlocks.empty()) { res.level = 1; return res; }

    int bestW = threatWins[0], bestEmpty = 7;
    for (int i = 0; i < nW; ++i) {
        int ec = 0;
        for (int k = 0; k < 6; ++k) if (bd.b[WINDOWS[threatWins[i]].cells[k]] == 0) ec++;
        if (ec < bestEmpty) { bestEmpty = ec; bestW = threatWins[i]; }
    }
    int firstCells[2], nF = 0;
    for (int k = 0; k < 6; ++k) {
        int c = WINDOWS[bestW].cells[k];
        if (bd.b[c] == 0 && nF < 2) firstCells[nF++] = c;
    }
    for (int fi = 0; fi < nF; ++fi) {
        int e1 = firstCells[fi];
        uint8_t hit2[SIZE]; std::memset(hit2, 0, sizeof(hit2));
        int remCount = 0, cand2[128], nC2 = 0;
        for (int i = 0; i < nW; ++i) {
            const Window& win = WINDOWS[threatWins[i]];
            bool covered = false;
            for (int k = 0; k < 6; ++k) if (win.cells[k] == e1) { covered = true; break; }
            if (covered) continue;
            remCount++;
            for (int k = 0; k < 6; ++k) {
                int c = win.cells[k];
                if (bd.b[c] == 0 && c != e1) {
                    if (hit2[c] == 0 && nC2 < 128) cand2[nC2++] = c;
                    hit2[c]++;
                }
            }
        }
        for (int j = 0; j < nC2; ++j) {
            if (hit2[cand2[j]] == remCount) {
                int a = std::min(e1, cand2[j]), b = std::max(e1, cand2[j]);
                bool dup = false;
                for (auto& pr : res.pairs) if (pr.first == a && pr.second == b) { dup = true; break; }
                if (!dup) res.pairs.push_back({a, b});
            }
        }
    }
    res.level = res.pairs.empty() ? 3 : 2;
    return res;
}

static bool findImmediateWin(const Board& bd, int me, int stonesLeft, int& out1, int& out2) {
    int need = 6 - stonesLeft, bestWin = -1, bestCnt = -1;
    for (int w = 0; w < NUM_WIN; ++w) {
        const Window& win = WINDOWS[w];
        int cnt = 0, blocked = 0;
        for (int k = 0; k < 6; ++k) {
            uint8_t v = bd.b[win.cells[k]];
            if (v == me) cnt++;
            else if (v != 0) { blocked = 1; break; }
        }
        if (!blocked && cnt >= need && cnt > bestCnt) {
            bestCnt = cnt; bestWin = w;
            if (cnt == 5) break;
        }
    }
    if (bestWin < 0) return false;
    out1 = -1; out2 = -1;
    for (int k = 0; k < 6; ++k) {
        int c = WINDOWS[bestWin].cells[k];
        if (bd.b[c] == 0) { if (out1 < 0) out1 = c; else { out2 = c; break; } }
    }
    return true;
}

// ============================================================
// GPU-Trained Hybrid Model (2D Depthwise-Separable ResNet + Pattern NNUE)
// ============================================================
struct HybridModel {
    bool loaded = false;
    // ResNet weights (BatchNorm folded into Conv weights/biases)
    std::vector<float> stemW, stemB; // [32*5*9], [32]
    std::vector<float> dwW[C_BLOCKS], dwB[C_BLOCKS]; // [32*25], [32]
    std::vector<float> pwW[C_BLOCKS], pwB[C_BLOCKS]; // [32*32], [32]
    std::vector<float> polW1, polB1, polW2; float polB2 = 0; // [8*32], [8], [8], scalar
    std::vector<float> valCW, valCB; // [4*32], [4]
    std::vector<float> valFC1W, valFC1B, valFC2W; float valFC2B = 0; // [32*24], [32], [32], scalar

    // Fast Pattern NNUE weights
    std::vector<float> vEmb, vW1, vB1, vW2, vB2, vW3; float vB3 = 0;

    bool loadBinary(const std::string& path) {
        std::ifstream ifs(path, std::ios::binary);
        if (!ifs) return false;
        auto readQ8 = [&](std::vector<float>& dst, size_t n) {
            float scale = 0;
            ifs.read(reinterpret_cast<char*>(&scale), 4);
            std::vector<int8_t> q(n);
            ifs.read(reinterpret_cast<char*>(q.data()), n);
            dst.resize(n);
            for (size_t i = 0; i < n; ++i) dst[i] = q[i] * scale;
        };
        auto readF32 = [&](float& f) { ifs.read(reinterpret_cast<char*>(&f), 4); };

        uint32_t magic = 0;
        ifs.read(reinterpret_cast<char*>(&magic), 4);
        if (magic != 0x3136434EU) return false; // "NC61"

        readQ8(stemW, C_CH * C_IN * 9); readQ8(stemB, C_CH);
        for (int b = 0; b < C_BLOCKS; ++b) {
            readQ8(dwW[b], C_CH * 25); readQ8(dwB[b], C_CH);
            readQ8(pwW[b], C_CH * C_CH); readQ8(pwB[b], C_CH);
        }
        readQ8(polW1, 8 * C_CH); readQ8(polB1, 8);
        readQ8(polW2, 8); readF32(polB2);
        readQ8(valCW, 4 * C_CH); readQ8(valCB, 4);
        readQ8(valFC1W, 32 * 24); readQ8(valFC1B, 32);
        readQ8(valFC2W, 32); readF32(valFC2B);

        readQ8(vEmb, NUM_VAL_PATS * VH);
        readQ8(vW1, V_H1 * V_IN); readQ8(vB1, V_H1);
        readQ8(vW2, V_H2 * V_H1); readQ8(vB2, V_H2);
        readQ8(vW3, V_H2); readF32(vB3);
        loaded = ifs.good();
        return loaded;
    }

    void extractGlobalAndPatterns(const Board& bd, int me, int stonesLeft,
                                  std::vector<int>& myPats, std::vector<int>& oppPats,
                                  float glob[16], float myHeat[SIZE], float oppHeat[SIZE]) const {
        myPats.clear(); oppPats.clear();
        std::memset(glob, 0, 16 * sizeof(float));
        if (myHeat) std::memset(myHeat, 0, SIZE * sizeof(float));
        if (oppHeat) std::memset(oppHeat, 0, SIZE * sizeof(float));
        int opp = 3 - me;
        int myCntHist[7] = {0}, oppCntHist[7] = {0};
        uint8_t myCellLines[SIZE] = {0}, oppCellLines[SIZE] = {0};

        for (int w = 0; w < NUM_WIN; ++w) {
            const Window& win = WINDOWS[w];
            int mc = 0, oc = 0, mMask = 0, oMask = 0;
            for (int k = 0; k < 6; ++k) {
                uint8_t v = bd.b[win.cells[k]];
                if (v == me) { mc++; mMask |= (1 << k); }
                else if (v == opp) { oc++; oMask |= (1 << k); }
            }
            if (mc > 0 && oc == 0) {
                myCntHist[mc]++;
                int l = (win.left < 0) ? 2 : (bd.b[win.left] == me ? 1 : (bd.b[win.left] == opp ? 2 : 0));
                int r = (win.right < 0) ? 2 : (bd.b[win.right] == me ? 1 : (bd.b[win.right] == opp ? 2 : 0));
                myPats.push_back(VAL_CANON_MAP[(mMask - 1) * 9 + l * 3 + r]);
                if (mc >= 2) {
                    float h = (mc == 2) ? 0.25f : (mc == 3 ? 0.6f : 1.0f);
                    for (int k = 0; k < 6; ++k) {
                        int c = win.cells[k];
                        if (bd.b[c] == 0) {
                            myCellLines[c]++;
                            if (myHeat && h > myHeat[c]) myHeat[c] = h;
                        }
                    }
                }
            } else if (oc > 0 && mc == 0) {
                oppCntHist[oc]++;
                int l = (win.left < 0) ? 2 : (bd.b[win.left] == opp ? 1 : (bd.b[win.left] == me ? 2 : 0));
                int r = (win.right < 0) ? 2 : (bd.b[win.right] == opp ? 1 : (bd.b[win.right] == me ? 2 : 0));
                oppPats.push_back(VAL_CANON_MAP[(oMask - 1) * 9 + l * 3 + r]);
                if (oc >= 2) {
                    float h = (oc == 2) ? 0.25f : (oc == 3 ? 0.6f : 1.0f);
                    for (int k = 0; k < 6; ++k) {
                        int c = win.cells[k];
                        if (bd.b[c] == 0) {
                            oppCellLines[c]++;
                            if (oppHeat && h > oppHeat[c]) oppHeat[c] = h;
                        }
                    }
                }
            }
        }
        int myForks = 0, oppForks = 0;
        for (int i = 0; i < SIZE; ++i) {
            if (myCellLines[i] >= 3) myForks++;
            if (oppCellLines[i] >= 3) oppForks++;
        }
        glob[0] = std::min(1.0f, myCntHist[2] / 20.0f);
        glob[1] = std::min(1.0f, myCntHist[3] / 10.0f);
        glob[2] = std::min(1.0f, myCntHist[4] / 4.0f);
        glob[3] = std::min(1.0f, myCntHist[5] / 2.0f);
        glob[4] = (myCntHist[4] + myCntHist[5] > 0) ? 1.0f : 0.0f;
        glob[5] = std::min(1.0f, myForks / 12.0f);
        glob[6] = std::min(1.0f, myCntHist[1] / 40.0f);
        glob[7] = std::min(1.0f, oppCntHist[2] / 20.0f);
        glob[8] = std::min(1.0f, oppCntHist[3] / 10.0f);
        glob[9] = std::min(1.0f, oppCntHist[4] / 4.0f);
        glob[10] = std::min(1.0f, oppCntHist[5] / 2.0f);
        glob[11] = (oppCntHist[4] + oppCntHist[5] > 0) ? 1.0f : 0.0f;
        glob[12] = std::min(1.0f, oppForks / 12.0f);
        glob[13] = std::min(1.0f, oppCntHist[1] / 40.0f);
        glob[14] = (stonesLeft == 2) ? 1.0f : 0.0f;
        glob[15] = std::min(1.0f, bd.moveCount / 80.0f);
    }

    // Ultra-fast Pattern NNUE leaf value
    float evalNNUE(const Board& bd, int me, int stonesLeft) const {
        thread_local std::vector<int> myPats, oppPats;
        float glob[16];
        extractGlobalAndPatterns(bd, me, stonesLeft, myPats, oppPats, glob, nullptr, nullptr);
        float in[V_IN]; std::memset(in, 0, sizeof(in));
        for (int p : myPats) {
            const float* e = &vEmb[p * VH];
            for (int h = 0; h < VH; ++h) in[h] += e[h];
        }
        for (int p : oppPats) {
            const float* e = &vEmb[p * VH];
            for (int h = 0; h < VH; ++h) in[VH + h] += e[h];
        }
        for (int h = 0; h < VH * 2; ++h) {
            float x = in[h] * 0.125f;
            in[h] = std::max(-4.0f, std::min(4.0f, x));
        }
        for (int g = 0; g < 16; ++g) in[VH * 2 + g] = glob[g];

        float h1[V_H1];
        for (int i = 0; i < V_H1; ++i) {
            float s = vB1[i];
            const float* w = &vW1[i * V_IN];
            for (int j = 0; j < V_IN; ++j) s += w[j] * in[j];
            h1[i] = s > 0.0f ? (s < 4.0f ? s : 4.0f) : 0.0f;
        }
        float h2[V_H2];
        for (int i = 0; i < V_H2; ++i) {
            float s = vB2[i];
            const float* w = &vW2[i * V_H1];
            for (int j = 0; j < V_H1; ++j) s += w[j] * h1[j];
            h2[i] = s > 0.0f ? (s < 4.0f ? s : 4.0f) : 0.0f;
        }
        float out = vB3;
        for (int i = 0; i < V_H2; ++i) out += vW3[i] * h2[i];
        return std::tanh(out);
    }

    // Full 2D Depthwise-Separable ResNet forward: returns 361 policy logits + board value
    float evalResNet(const Board& bd, int me, int stonesLeft, float outPolicy[SIZE]) const {
        thread_local std::vector<int> myPats, oppPats;
        float glob[16], myHeat[SIZE], oppHeat[SIZE];
        extractGlobalAndPatterns(bd, me, stonesLeft, myPats, oppPats, glob, myHeat, oppHeat);

        int opp = 3 - me;
        float inp[C_IN * SIZE];
        float slVal = (stonesLeft == 2) ? 1.0f : 0.0f;
        for (int i = 0; i < SIZE; ++i) {
            inp[0 * SIZE + i] = (bd.b[i] == me) ? 1.0f : 0.0f;
            inp[1 * SIZE + i] = (bd.b[i] == opp) ? 1.0f : 0.0f;
            inp[2 * SIZE + i] = myHeat[i];
            inp[3 * SIZE + i] = oppHeat[i];
            inp[4 * SIZE + i] = slVal;
        }

        float feat[C_CH * SIZE], tmp[C_CH * SIZE];
        // Stem 3x3 Conv
        for (int oc = 0; oc < C_CH; ++oc) {
            float b0 = stemB[oc];
            for (int y = 0; y < N; ++y) {
                for (int x = 0; x < N; ++x) {
                    float s = b0;
                    for (int ic = 0; ic < C_IN; ++ic) {
                        const float* kw = &stemW[(oc * C_IN + ic) * 9];
                        const float* ip = &inp[ic * SIZE];
                        for (int ky = -1; ky <= 1; ++ky) {
                            int yy = y + ky;
                            if (yy < 0 || yy >= N) continue;
                            for (int kx = -1; kx <= 1; ++kx) {
                                int xx = x + kx;
                                if (xx < 0 || xx >= N) continue;
                                s += kw[(ky + 1) * 3 + (kx + 1)] * ip[yy * N + xx];
                            }
                        }
                    }
                    feat[oc * SIZE + y * N + x] = s > 0.0f ? s : 0.0f;
                }
            }
        }

        // 4x Depthwise 5x5 + Pointwise 1x1 Residual Blocks
        for (int blk = 0; blk < C_BLOCKS; ++blk) {
            // Depthwise 5x5 + ReLU
            for (int c = 0; c < C_CH; ++c) {
                const float* kw = &dwW[blk][c * 25];
                const float* ip = &feat[c * SIZE];
                float* op = &tmp[c * SIZE];
                float b0 = dwB[blk][c];
                for (int y = 0; y < N; ++y) {
                    for (int x = 0; x < N; ++x) {
                        float s = b0;
                        for (int ky = -2; ky <= 2; ++ky) {
                            int yy = y + ky;
                            if (yy < 0 || yy >= N) continue;
                            for (int kx = -2; kx <= 2; ++kx) {
                                int xx = x + kx;
                                if (xx < 0 || xx >= N) continue;
                                s += kw[(ky + 2) * 5 + (kx + 2)] * ip[yy * N + xx];
                            }
                        }
                        op[y * N + x] = s > 0.0f ? s : 0.0f;
                    }
                }
            }
            // Pointwise 1x1 + Residual + ReLU
            for (int i = 0; i < SIZE; ++i) {
                float col[C_CH];
                for (int c = 0; c < C_CH; ++c) col[c] = tmp[c * SIZE + i];
                for (int oc = 0; oc < C_CH; ++oc) {
                    float s = pwB[blk][oc] + feat[oc * SIZE + i];
                    const float* kw = &pwW[blk][oc * C_CH];
                    for (int ic = 0; ic < C_CH; ++ic) s += kw[ic] * col[ic];
                    feat[oc * SIZE + i] = s > 0.0f ? s : 0.0f;
                }
            }
        }

        // Policy head
        if (outPolicy) {
            for (int i = 0; i < SIZE; ++i) {
                float pOut = polB2;
                for (int oc = 0; oc < 8; ++oc) {
                    float s = polB1[oc];
                    const float* kw = &polW1[oc * C_CH];
                    for (int ic = 0; ic < C_CH; ++ic) s += kw[ic] * feat[ic * SIZE + i];
                    if (s > 0.0f) pOut += polW2[oc] * s;
                }
                outPolicy[i] = pOut;
            }
        }

        // Value head: Conv(32->4) + ReLU -> AvgPool(4) + MaxPool(4) + glob(16) -> FC(24->32->1) tanh
        float vPool[24];
        for (int c = 0; c < 4; ++c) {
            float sum = 0.0f, mx = 0.0f;
            const float* kw = &valCW[c * C_CH];
            float b0 = valCB[c];
            for (int i = 0; i < SIZE; ++i) {
                float s = b0;
                for (int ic = 0; ic < C_CH; ++ic) s += kw[ic] * feat[ic * SIZE + i];
                if (s > 0.0f) { sum += s; if (s > mx) mx = s; }
            }
            vPool[c] = sum / SIZE;
            vPool[4 + c] = mx;
        }
        for (int g = 0; g < 16; ++g) vPool[8 + g] = glob[g];

        float vh[32];
        for (int i = 0; i < 32; ++i) {
            float s = valFC1B[i];
            const float* w = &valFC1W[i * 24];
            for (int j = 0; j < 24; ++j) s += w[j] * vPool[j];
            vh[i] = s > 0.0f ? s : 0.0f;
        }
        float vOut = valFC2B;
        for (int i = 0; i < 32; ++i) vOut += valFC2W[i] * vh[i];
        return std::tanh(vOut);
    }
};

// ============================================================
// Heuristic + Tactical + Hybrid Searcher
// ============================================================
static float heuristicCellScore(const Board& bd, int pos, int me) {
    int opp = 3 - me;
    static constexpr float ATT[6] = {0.0f, 3.0f, 28.0f, 260.0f, 4200.0f, 50000.0f};
    static constexpr float DEF[6] = {0.0f, 2.5f, 24.0f, 240.0f, 4500.0f, 55000.0f};
    float s = 0.0f;
    int a3 = 0, d3 = 0, a2 = 0, d2 = 0;
    for (int wi : CELL_WINDOWS[pos]) {
        const Window& win = WINDOWS[wi];
        int mc = 0, oc = 0;
        for (int k = 0; k < 6; ++k) {
            uint8_t v = bd.b[win.cells[k]];
            if (v == me) mc++; else if (v != 0) oc++;
        }
        if (oc == 0 && mc > 0) { s += ATT[mc]; if (mc == 3) a3++; else if (mc == 2) a2++; }
        if (mc == 0 && oc > 0) { s += DEF[oc]; if (oc == 3) d3++; else if (oc == 2) d2++; }
    }
    if (a3 >= 2) s += 450.0f;
    if (d3 >= 2) s += 420.0f;
    if (a2 >= 3) s += 80.0f;
    if (d2 >= 3) s += 70.0f;
    int x = pos % N, y = pos / N;
    s += (18 - std::abs(x - 9) - std::abs(y - 9)) * 0.4f;
    return s;
}

static float heuristicBoardEval(const Board& bd, int me) {
    int opp = 3 - me;
    static constexpr float WVAL[7] = {0.0f, 2.0f, 24.0f, 220.0f, 2800.0f, 8000.0f, 100000.0f};
    float score = 0.0f;
    for (int w = 0; w < NUM_WIN; ++w) {
        const Window& win = WINDOWS[w];
        int mc = 0, oc = 0;
        for (int k = 0; k < 6; ++k) {
            uint8_t v = bd.b[win.cells[k]];
            if (v == me) mc++; else if (v != 0) oc++;
        }
        if (oc == 0 && mc > 0) score += WVAL[mc];
        else if (mc == 0 && oc > 0) score -= WVAL[oc] * 1.08f;
    }
    return std::tanh(score / 1800.0f);
}

static std::vector<int> getCandidates(const Board& bd, int radius = 2) {
    uint8_t mark[SIZE]; std::memset(mark, 0, sizeof(mark));
    std::vector<int> out;
    if (bd.moveCount == 0) { out.push_back(9 * N + 9); return out; }
    for (int i = 0; i < SIZE; ++i) {
        if (!bd.b[i]) continue;
        int x = i % N, y = i / N;
        for (int dy = -radius; dy <= radius; ++dy) {
            int yy = y + dy; if (yy < 0 || yy >= N) continue;
            for (int dx = -radius; dx <= radius; ++dx) {
                int xx = x + dx; if (xx < 0 || xx >= N) continue;
                int p = yy * N + xx;
                if (!bd.b[p] && !mark[p]) { mark[p] = 1; out.push_back(p); }
            }
        }
    }
    if (out.empty()) for (int i = 0; i < SIZE; ++i) if (!bd.b[i]) out.push_back(i);
    return out;
}

struct MovePair { int p1, p2; float score; };

struct Searcher {
    const HybridModel* model = nullptr;
    bool useNN = false;
    bool useTSS = true;
    int nodes = 0, nodeLimit = 10000;
    std::unordered_map<uint64_t, int8_t> tssTT;

    float evalLeaf(const Board& bd, int me) {
        if (useNN && model && model->loaded) {
            return 0.72f * model->evalNNUE(bd, me, bd.stonesLeft()) + 0.28f * heuristicBoardEval(bd, me);
        }
        return heuristicBoardEval(bd, me);
    }

    std::vector<MovePair> genPairs(Board& bd, int me, int topSingles, int maxPairs, const float* policyMap) {
        std::vector<MovePair> res;
        auto cellScore = [&](int c) -> float {
            float h = heuristicCellScore(bd, c, me);
            if (policyMap) h += policyMap[c] * 220.0f;
            return h;
        };
        ThreatInfo oppT = analyzeThreats(bd, 3 - me);
        if (oppT.level == 3) {
            auto cands = getCandidates(bd, 2);
            if (cands.size() >= 2) res.push_back({cands[0], cands[1], -1000.0f});
            return res;
        }
        if (oppT.level == 2) {
            for (auto& pr : oppT.pairs) res.push_back({pr.first, pr.second, cellScore(pr.first) + cellScore(pr.second)});
            std::sort(res.begin(), res.end(), [](const MovePair& a, const MovePair& b) { return a.score > b.score; });
            if ((int)res.size() > maxPairs) res.resize(maxPairs);
            return res;
        }
        if (oppT.level == 1) {
            std::vector<std::pair<float, int>> blocks;
            for (int bc : oppT.singleBlocks) blocks.push_back({cellScore(bc), bc});
            std::sort(blocks.begin(), blocks.end(), [](auto& a, auto& b) { return a.first > b.first; });
            int nb = std::min((int)blocks.size(), 4);
            for (int bi = 0; bi < nb; ++bi) {
                int p1 = blocks[bi].second;
                bd.place(p1, me);
                auto cands = getCandidates(bd, 2);
                std::vector<std::pair<float, int>> scs;
                for (int c : cands) scs.push_back({cellScore(c), c});
                std::sort(scs.begin(), scs.end(), [](auto& a, auto& b) { return a.first > b.first; });
                int k2 = std::min((int)scs.size(), std::max(4, maxPairs / nb));
                for (int j = 0; j < k2; ++j) res.push_back({p1, scs[j].second, blocks[bi].first + scs[j].first});
                bd.unplace(p1, me);
            }
            std::sort(res.begin(), res.end(), [](const MovePair& a, const MovePair& b) { return a.score > b.score; });
            if ((int)res.size() > maxPairs) res.resize(maxPairs);
            return res;
        }

        auto cands = getCandidates(bd, 2);
        std::vector<std::pair<float, int>> sc1;
        for (int c : cands) sc1.push_back({cellScore(c), c});
        std::sort(sc1.begin(), sc1.end(), [](auto& a, auto& b) { return a.first > b.first; });
        int k1 = std::min((int)sc1.size(), topSingles);
        std::vector<uint64_t> seenPair;
        for (int i = 0; i < k1; ++i) {
            int p1 = sc1[i].second;
            for (int j = i + 1; j < k1; ++j) {
                int p2 = sc1[j].second;
                seenPair.push_back(((uint64_t)std::min(p1, p2) << 10) | std::max(p1, p2));
                res.push_back({p1, p2, sc1[i].first + sc1[j].first});
            }
            if (i < 4) {
                bd.place(p1, me);
                for (int wi : CELL_WINDOWS[p1]) {
                    const Window& win = WINDOWS[wi];
                    int mc = 0, oc = 0;
                    for (int k = 0; k < 6; ++k) {
                        uint8_t v = bd.b[win.cells[k]];
                        if (v == me) mc++; else if (v != 0) { oc++; break; }
                    }
                    if (oc == 0 && mc >= 3) {
                        for (int k = 0; k < 6; ++k) {
                            int p2 = win.cells[k];
                            if (bd.b[p2] != 0) continue;
                            uint64_t key = ((uint64_t)std::min(p1, p2) << 10) | std::max(p1, p2);
                            if (std::find(seenPair.begin(), seenPair.end(), key) == seenPair.end()) {
                                seenPair.push_back(key);
                                res.push_back({p1, p2, sc1[i].first + cellScore(p2) + 140.0f});
                            }
                        }
                    }
                }
                bd.unplace(p1, me);
            }
        }
        std::sort(res.begin(), res.end(), [](const MovePair& a, const MovePair& b) { return a.score > b.score; });
        if ((int)res.size() > maxPairs) res.resize(maxPairs);
        return res;
    }

    std::vector<MovePair> genDoubleThreats(Board& bd, int me, int maxOut) {
        std::vector<MovePair> out;
        ThreatInfo oppT = analyzeThreats(bd, 3 - me);
        if (oppT.level >= 2) return out;
        uint8_t hot[SIZE]; std::memset(hot, 0, sizeof(hot));
        std::vector<int> hotCells;
        for (int w = 0; w < NUM_WIN; ++w) {
            const Window& win = WINDOWS[w];
            int mc = 0, oc = 0;
            for (int k = 0; k < 6; ++k) {
                uint8_t v = bd.b[win.cells[k]];
                if (v == me) mc++; else if (v != 0) { oc++; break; }
            }
            if (oc == 0 && mc >= 2) {
                for (int k = 0; k < 6; ++k) {
                    int c = win.cells[k];
                    if (bd.b[c] == 0 && !hot[c]) { hot[c] = 1; hotCells.push_back(c); }
                }
            }
        }
        if (hotCells.empty()) return out;
        std::vector<std::pair<float, int>> ranked;
        for (int c : hotCells) ranked.push_back({heuristicCellScore(bd, c, me), c});
        std::sort(ranked.begin(), ranked.end(), [](auto& a, auto& b) { return a.first > b.first; });

        if (oppT.level == 1) {
            for (int p1 : oppT.singleBlocks) {
                bd.place(p1, me);
                int lim = std::min((int)ranked.size(), 16);
                for (int j = 0; j < lim; ++j) {
                    int p2 = ranked[j].second;
                    if (p2 == p1 || bd.b[p2]) continue;
                    bd.place(p2, me);
                    ThreatInfo myT = analyzeThreats(bd, me);
                    bd.unplace(p2, me);
                    if (myT.level >= 2) out.push_back({p1, p2, (myT.level >= 3 ? 1e6f : 0.0f) + ranked[j].first});
                }
                bd.unplace(p1, me);
            }
        } else {
            int lim = std::min((int)ranked.size(), 16);
            for (int i = 0; i < lim; ++i) {
                int p1 = ranked[i].second;
                bd.place(p1, me);
                for (int j = i + 1; j < lim; ++j) {
                    int p2 = ranked[j].second;
                    bd.place(p2, me);
                    ThreatInfo myT = analyzeThreats(bd, me);
                    bd.unplace(p2, me);
                    if (myT.level >= 2) out.push_back({p1, p2, (myT.level >= 3 ? 1e6f : 0.0f) + ranked[i].first + ranked[j].first});
                }
                bd.unplace(p1, me);
            }
        }
        std::sort(out.begin(), out.end(), [](const MovePair& a, const MovePair& b) { return a.score > b.score; });
        if ((int)out.size() > maxOut) out.resize(maxOut);
        return out;
    }

    bool tssWin(Board& bd, int attacker, int depth, int& winP1, int& winP2) {
        if (nodes > nodeLimit) return false;
        nodes++;
        int w1, w2;
        if (findImmediateWin(bd, attacker, 2, w1, w2)) { winP1 = w1; winP2 = w2; return true; }
        if (depth <= 0) return false;
        uint64_t key = bd.hash ^ ZOBRIST_TURN[attacker] ^ ((uint64_t)depth << 58);
        auto it = tssTT.find(key);
        if (it != tssTT.end()) return it->second > 0;

        auto threats = genDoubleThreats(bd, attacker, depth >= 4 ? 10 : 6);
        int defender = 3 - attacker;
        for (const auto& mv : threats) {
            bd.place(mv.p1, attacker);
            bd.place(mv.p2, attacker);
            ThreatInfo myT = analyzeThreats(bd, attacker);
            int dw1, dw2;
            bool defWinsNow = findImmediateWin(bd, defender, 2, dw1, dw2);
            if (myT.level >= 3) {
                bd.unplace(mv.p2, attacker); bd.unplace(mv.p1, attacker);
                if (!defWinsNow) { winP1 = mv.p1; winP2 = mv.p2; tssTT[key] = 1; return true; }
                continue;
            }
            if (defWinsNow) { bd.unplace(mv.p2, attacker); bd.unplace(mv.p1, attacker); continue; }
            bool allLost = !myT.pairs.empty();
            for (const auto& dp : myT.pairs) {
                bd.place(dp.first, defender); bd.place(dp.second, defender);
                int d1 = -1, d2 = -1;
                bool sub = tssWin(bd, attacker, depth - 2, d1, d2);
                bd.unplace(dp.second, defender); bd.unplace(dp.first, defender);
                if (!sub) { allLost = false; break; }
            }
            bd.unplace(mv.p2, attacker); bd.unplace(mv.p1, attacker);
            if (allLost) { winP1 = mv.p1; winP2 = mv.p2; tssTT[key] = 1; return true; }
        }
        tssTT[key] = -1;
        return false;
    }

    float alphaBeta(Board& bd, int me, int depth, float alpha, float beta) {
        if (nodes > nodeLimit) return evalLeaf(bd, me);
        nodes++;
        int w1, w2;
        if (findImmediateWin(bd, me, 2, w1, w2)) return 0.99f;
        ThreatInfo oppT = analyzeThreats(bd, 3 - me);
        if (oppT.level >= 3) return -0.98f;
        if (depth <= 0) return evalLeaf(bd, me);

        auto pairs = genPairs(bd, me, 8, depth >= 2 ? 10 : 7, nullptr);
        if (pairs.empty()) return 0.0f;
        float best = -2.0f;
        for (const auto& mv : pairs) {
            bd.place(mv.p1, me); bd.place(mv.p2, me);
            float v = -alphaBeta(bd, 3 - me, depth - 1, -beta, -alpha);
            bd.unplace(mv.p2, me); bd.unplace(mv.p1, me);
            if (v > best) best = v;
            if (v > alpha) alpha = v;
            if (alpha >= beta) break;
        }
        return best;
    }

    MovePair chooseTurn(Board& bd, int depth, int tssDepth, float temp, std::mt19937& rng) {
        int me = bd.turn(), sl = bd.stonesLeft();
        nodes = 0; tssTT.clear();
        if (bd.moveCount == 0) return {9 * N + 9, -1, 0.0f};
        int w1, w2;
        if (findImmediateWin(bd, me, sl, w1, w2)) return {w1, w2, 1.0f};

        if (useTSS && tssDepth > 0) {
            int tp1 = -1, tp2 = -1, saved = nodeLimit;
            nodeLimit = 4000;
            bool won = tssWin(bd, me, tssDepth, tp1, tp2);
            nodeLimit = saved;
            if (won && tp1 >= 0 && tp2 >= 0) return {tp1, tp2, 0.99f};
        }

        float policyMap[SIZE];
        const float* pPtr = nullptr;
        if (useNN && model && model->loaded) {
            model->evalResNet(bd, me, sl, policyMap);
            pPtr = policyMap;
        }

        auto pairs = genPairs(bd, me, 11, 14, pPtr);
        if (pairs.empty()) return {-1, -1, 0.0f};
        std::vector<float> vals(pairs.size(), -2.0f);
        float alpha = -2.0f;
        int bestIdx = 0;
        for (size_t i = 0; i < pairs.size(); ++i) {
            bd.place(pairs[i].p1, me); bd.place(pairs[i].p2, me);
            float v = -alphaBeta(bd, 3 - me, depth - 1, -2.0f, (temp > 0.0f ? 2.0f : -alpha));
            // ResNet root value refinement on top moves
            if (useNN && model && model->loaded && i < 6 && std::abs(v) < 0.9f) {
                float rv = -model->evalResNet(bd, 3 - me, 2, nullptr);
                v = 0.65f * v + 0.35f * rv;
            }
            if (useTSS && tssDepth >= 4 && v > -0.8f && i < 6) {
                int op1 = -1, op2 = -1, saved = nodeLimit;
                nodes = 0; nodeLimit = 1200; tssTT.clear();
                if (tssWin(bd, 3 - me, 4, op1, op2)) v = -0.95f;
                nodeLimit = saved;
            }
            bd.unplace(pairs[i].p2, me); bd.unplace(pairs[i].p1, me);
            vals[i] = v;
            if (v > vals[bestIdx]) bestIdx = (int)i;
            if (v > alpha) alpha = v;
        }

        int chosen = bestIdx;
        if (temp > 0.0f && pairs.size() > 1) {
            float maxV = vals[bestIdx], sum = 0.0f;
            std::vector<float> probs(pairs.size());
            for (size_t i = 0; i < pairs.size(); ++i) {
                probs[i] = (vals[i] < maxV - 0.35f) ? 0.0f : std::exp((vals[i] - maxV) / temp);
                sum += probs[i];
            }
            if (sum > 0.0f) {
                std::uniform_real_distribution<float> u(0.0f, sum);
                float r = u(rng), acc = 0.0f;
                for (size_t i = 0; i < pairs.size(); ++i) { acc += probs[i]; if (r <= acc) { chosen = (int)i; break; } }
            }
        }
        return {pairs[chosen].p1, pairs[chosen].p2, vals[chosen]};
    }
};

// Packed binary sample format read directly by PyTorch GPU trainer!
#pragma pack(push, 1)
struct BinSample {
    uint8_t board[SIZE]; // 361
    uint8_t turn;        // 1 or 2
    uint8_t stonesLeft;  // 1 or 2
    uint16_t moveCount;
    int16_t p1;
    int16_t p2;
    float targetVal;
};
#pragma pack(pop)

int main(int argc, char** argv) {
    init_tables();
    std::string mode = "gen";
    std::string weightsPath = "";
    std::string outPath = "samples.bin";
    int numGames = 1000, depth = 2, tssDepth = 4;
    uint64_t seed = 2026;

    for (int i = 1; i < argc; ++i) {
        std::string a = argv[i];
        if (a == "--mode" && i + 1 < argc) mode = argv[++i];
        else if (a == "--weights" && i + 1 < argc) weightsPath = argv[++i];
        else if (a == "--out" && i + 1 < argc) outPath = argv[++i];
        else if (a == "--games" && i + 1 < argc) numGames = std::stoi(argv[++i]);
        else if (a == "--depth" && i + 1 < argc) depth = std::stoi(argv[++i]);
        else if (a == "--tss" && i + 1 < argc) tssDepth = std::stoi(argv[++i]);
        else if (a == "--seed" && i + 1 < argc) seed = std::stoull(argv[++i]);
    }

    HybridModel model;
    bool useNN = false;
    if (!weightsPath.empty()) {
        useNN = model.loadBinary(weightsPath);
        if (!useNN) { std::cerr << "Failed to load weights: " << weightsPath << "\n"; return 1; }
    }

    int nThreads = std::max(1, (int)std::thread::hardware_concurrency());

    if (mode == "gen") {
        auto t0 = std::chrono::steady_clock::now();
        std::atomic<int> done{0};
        std::vector<std::vector<BinSample>> perThread(nThreads);
        std::vector<std::thread> workers;
        for (int t = 0; t < nThreads; ++t) {
            workers.emplace_back([&, t]() {
                std::mt19937 rng((uint32_t)(seed + t * 99991ULL));
                Searcher sr; sr.model = &model; sr.useNN = useNN; sr.useTSS = true; sr.nodeLimit = 3000;
                while (true) {
                    int gid = done.fetch_add(1);
                    if (gid >= numGames) break;
                    Board bd; bd.place(9 * N + 9, 1);
                    int randTurns = (gid % 3 == 0) ? 2 : 1;
                    std::vector<BinSample> traj;
                    int winner = 0;
                    for (int ply = 0; ply < 110; ++ply) {
                        int me = bd.turn();
                        float temp = (ply < randTurns) ? 0.35f : (ply < 6 ? 0.14f : 0.03f);
                        MovePair mv = sr.chooseTurn(bd, depth, tssDepth, temp, rng);
                        if (mv.p1 < 0) break;
                        BinSample sp;
                        std::memcpy(sp.board, bd.b, SIZE);
                        sp.turn = (uint8_t)me;
                        sp.stonesLeft = (uint8_t)bd.stonesLeft();
                        sp.moveCount = (uint16_t)bd.moveCount;
                        sp.p1 = (int16_t)mv.p1;
                        sp.p2 = (int16_t)mv.p2;
                        sp.targetVal = mv.score;
                        traj.push_back(sp);

                        bd.place(mv.p1, me);
                        if (bd.checkWinAt(mv.p1)) { winner = me; break; }
                        if (mv.p2 >= 0 && bd.b[mv.p2] == 0) {
                            bd.place(mv.p2, me);
                            if (bd.checkWinAt(mv.p2)) { winner = me; break; }
                        }
                        if (bd.moveCount >= SIZE - 1) break;
                    }
                    for (auto& sp : traj) {
                        float z = (winner == 0) ? 0.0f : (winner == sp.turn ? 1.0f : -1.0f);
                        float q = std::max(-1.0f, std::min(1.0f, sp.targetVal));
                        sp.targetVal = 0.65f * z + 0.35f * q;
                        perThread[t].push_back(sp);
                    }
                }
            });
        }
        for (auto& th : workers) th.join();
        std::ofstream ofs(outPath, std::ios::binary);
        size_t total = 0;
        for (auto& v : perThread) {
            if (!v.empty()) ofs.write(reinterpret_cast<const char*>(v.data()), v.size() * sizeof(BinSample));
            total += v.size();
        }
        double sec = std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count();
        std::printf("[SelfPlay] %d games -> %zu positions written to %s in %.1fs (useNN=%d, threads=%d)\n",
                    numGames, total, outPath.c_str(), sec, (int)useNN, nThreads);
    } else if (mode == "arena") {
        std::atomic<int> done{0}, godW{0}, medW{0}, draws{0};
        std::vector<std::thread> workers;
        for (int t = 0; t < nThreads; ++t) {
            workers.emplace_back([&, t]() {
                std::mt19937 rng((uint32_t)(seed + t * 1337));
                Searcher god, med;
                god.model = &model; god.useNN = useNN; god.useTSS = true; god.nodeLimit = 6000;
                med.model = nullptr; med.useNN = false; med.useTSS = false; med.nodeLimit = 3000;
                while (true) {
                    int gid = done.fetch_add(1);
                    if (gid >= numGames) break;
                    int godColor = (gid % 2 == 0) ? 1 : 2;
                    Board bd; bd.place(9 * N + 9, 1);
                    int winner = 0;
                    for (int ply = 0; ply < 130; ++ply) {
                        int me = bd.turn();
                        float temp = (ply < 2) ? 0.14f : 0.0f;
                        MovePair mv = (me == godColor)
                            ? god.chooseTurn(bd, depth, tssDepth, temp, rng)
                            : med.chooseTurn(bd, 2, 0, temp, rng);
                        if (mv.p1 < 0) break;
                        bd.place(mv.p1, me);
                        if (bd.checkWinAt(mv.p1)) { winner = me; break; }
                        if (mv.p2 >= 0 && bd.b[mv.p2] == 0) {
                            bd.place(mv.p2, me);
                            if (bd.checkWinAt(mv.p2)) { winner = me; break; }
                        }
                        if (bd.moveCount >= SIZE - 1) break;
                    }
                    if (winner == godColor) godW++;
                    else if (winner == 3 - godColor) medW++;
                    else draws++;
                }
            });
        }
        for (auto& th : workers) th.join();
        std::printf("[Arena %d games] God(GPU-ResNet+NNUE+TSS) = %d W | Medium(Heuristic) = %d W | Draws = %d | God Score = %.1f%%\n",
                    numGames, godW.load(), medW.load(), draws.load(),
                    100.0 * (godW.load() + 0.5 * draws.load()) / std::max(1, numGames));
    }
    return 0;
}
