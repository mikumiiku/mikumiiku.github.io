"""
Connect6 (19x19) GPU Training Pipeline (PyTorch CUDA on RTX 3060 + 16-Thread C++ Self-Play)
Trains BOTH:
  1. 2D Depthwise-Separable ResNet (5x19x19 -> 4 ResBlocks(32ch, 5x5 DW + 1x1 PW) -> 361 Policy + Value)
  2. Ultra-Fast Pattern NNUE (306 canonical 8-cell patterns -> 48d acc + 16 global -> 64 -> 32 -> 1 tanh)
Exports folded & Int8-quantized weights to both:
  - weights.bin (for C++ self-play / arena)
  - web/static/js/games/connect6-weights.js (for browser Web Worker inference)
"""

import base64
import math
import os
import struct
import subprocess
import sys
import time
import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

N = 19
SIZE = N * N  # 361
DX = [1, 0, 1, 1]
DY = [0, 1, 1, -1]

# Build exact window & canonical pattern tables (identical to C++ and JS)
def build_tables():
    seen = [-1] * (63 * 9)
    num_pats = 0
    for core in range(1, 64):
        for l in range(3):
            for r in range(3):
                raw = (core - 1) * 9 + l * 3 + r
                if seen[raw] != -1:
                    continue
                rcore = 0
                for b in range(6):
                    if core & (1 << b):
                        rcore |= 1 << (5 - b)
                rraw = (rcore - 1) * 9 + r * 3 + l
                seen[raw] = num_pats
                seen[rraw] = num_pats
                num_pats += 1
    val_canon = np.array(seen, dtype=np.int32)

    win_cells = []
    win_lr = []
    for d in range(4):
        dx, dy = DX[d], DY[d]
        for y in range(N):
            for x in range(N):
                ex, ey = x + 5 * dx, y + 5 * dy
                if 0 <= ex < N and 0 <= ey < N:
                    cells = [(y + k * dy) * N + (x + k * dx) for k in range(6)]
                    lx, ly = x - dx, y - dy
                    rx, ry = x + 6 * dx, y + 6 * dy
                    left = (ly * N + lx) if (0 <= lx < N and 0 <= ly < N) else SIZE
                    right = (ry * N + rx) if (0 <= rx < N and 0 <= ry < N) else SIZE
                    win_cells.append(cells)
                    win_lr.append((left, right))
    return val_canon, num_pats, np.array(win_cells, dtype=np.int64), np.array(win_lr, dtype=np.int64)


VAL_CANON_NP, NUM_VAL_PATS, WIN_CELLS_NP, WIN_LR_NP = build_tables()
assert len(WIN_CELLS_NP) == 924 and NUM_VAL_PATS == 294


class Connect6ResNet(nn.Module):
    def __init__(self, ch=32, blocks=4):
        super().__init__()
        self.stem_conv = nn.Conv2d(5, ch, kernel_size=3, padding=1, bias=False)
        self.stem_bn = nn.BatchNorm2d(ch)
        self.dw_convs = nn.ModuleList([nn.Conv2d(ch, ch, kernel_size=5, padding=2, groups=ch, bias=False) for _ in range(blocks)])
        self.dw_bns = nn.ModuleList([nn.BatchNorm2d(ch) for _ in range(blocks)])
        self.pw_convs = nn.ModuleList([nn.Conv2d(ch, ch, kernel_size=1, bias=False) for _ in range(blocks)])
        self.pw_bns = nn.ModuleList([nn.BatchNorm2d(ch) for _ in range(blocks)])

        self.pol_conv1 = nn.Conv2d(ch, 8, kernel_size=1)
        self.pol_conv2 = nn.Conv2d(8, 1, kernel_size=1)

        self.val_conv = nn.Conv2d(ch, 4, kernel_size=1)
        self.val_fc1 = nn.Linear(24, 32)
        self.val_fc2 = nn.Linear(32, 1)

    def forward(self, x, glob):
        h = F.relu(self.stem_bn(self.stem_conv(x)))
        for dw, dbn, pw, pbn in zip(self.dw_convs, self.dw_bns, self.pw_convs, self.pw_bns):
            r = F.relu(dbn(dw(h)))
            r = pbn(pw(r))
            h = F.relu(h + r)

        p = self.pol_conv2(F.relu(self.pol_conv1(h))).flatten(1)  # (B, 361)

        v = F.relu(self.val_conv(h))  # (B, 4, 19, 19)
        v_avg = v.mean(dim=(2, 3))
        v_max = v.amax(dim=(2, 3))
        vf = torch.cat([v_avg, v_max, glob], dim=1)  # (B, 24)
        val = torch.tanh(self.val_fc2(F.relu(self.val_fc1(vf)))).squeeze(1)
        return p, val


class Connect6NNUE(nn.Module):
    def __init__(self, num_pats=306, vh=48):
        super().__init__()
        self.emb = nn.Embedding(num_pats + 1, vh, padding_idx=num_pats)
        nn.init.normal_(self.emb.weight, 0.0, 0.08)
        with torch.no_grad():
            self.emb.weight[num_pats].zero_()
        self.fc1 = nn.Linear(vh * 2 + 16, 64)
        self.fc2 = nn.Linear(64, 32)
        self.fc3 = nn.Linear(32, 1)

    def forward(self, my_pats, opp_pats, glob):
        # my_pats, opp_pats: (B, 924) with padding_idx=306 for inactive windows
        acc_me = self.emb(my_pats).sum(dim=1) * 0.125
        acc_opp = self.emb(opp_pats).sum(dim=1) * 0.125
        acc = torch.clamp(torch.cat([acc_me, acc_opp], dim=1), -4.0, 4.0)
        x = torch.cat([acc, glob], dim=1)
        h1 = torch.clamp(F.relu(self.fc1(x)), 0.0, 4.0)
        h2 = torch.clamp(F.relu(self.fc2(h1)), 0.0, 4.0)
        return torch.tanh(self.fc3(h2)).squeeze(1)


# Vectorized GPU feature extraction directly from raw boards!
class GPUFeatureExtractor:
    def __init__(self, device):
        self.device = device
        self.win_cells = torch.from_numpy(WIN_CELLS_NP).to(device)  # (924, 6)
        self.win_lr = torch.from_numpy(WIN_LR_NP).to(device)        # (924, 2)
        self.val_canon = torch.from_numpy(VAL_CANON_NP).to(device)  # (567,)
        self.bits = torch.tensor([1, 2, 4, 8, 16, 32], device=device, dtype=torch.long)

    @torch.no_grad()
    def extract(self, boards, turns, stones_left, move_counts):
        # boards: (B, 361) uint8 on GPU
        B = boards.shape[0]
        me = turns.unsqueeze(1)              # (B, 1)
        opp = (3 - turns).unsqueeze(1)       # (B, 1)
        is_me = (boards == me)               # (B, 361)
        is_opp = (boards == opp)             # (B, 361)
        is_empty = (boards == 0)             # (B, 361)

        # Pad board with sentinel wall cell at index 361
        pad_me = F.pad(is_me, (0, 1), value=False)
        pad_opp = F.pad(is_opp, (0, 1), value=False)
        pad_wall = torch.zeros((B, SIZE + 1), dtype=torch.bool, device=self.device)
        pad_wall[:, SIZE] = True

        # Gather 6 core cells for all 924 windows: (B, 924, 6)
        w_me = is_me[:, self.win_cells]
        w_opp = is_opp[:, self.win_cells]
        mc = w_me.sum(dim=2)   # (B, 924)
        oc = w_opp.sum(dim=2)  # (B, 924)

        my_act = (mc > 0) & (oc == 0)
        opp_act = (oc > 0) & (mc == 0)

        m_mask = (w_me.long() * self.bits).sum(dim=2)   # 0..63
        o_mask = (w_opp.long() * self.bits).sum(dim=2)  # 0..63

        left_idx = self.win_lr[:, 0]   # (924,)
        right_idx = self.win_lr[:, 1]  # (924,)

        # Neighbor encoding: 0=empty, 1=same, 2=other/wall
        ml = torch.where(pad_me[:, left_idx], 1, torch.where(pad_opp[:, left_idx] | pad_wall[:, left_idx], 2, 0))
        mr = torch.where(pad_me[:, right_idx], 1, torch.where(pad_opp[:, right_idx] | pad_wall[:, right_idx], 2, 0))
        ol = torch.where(pad_opp[:, left_idx], 1, torch.where(pad_me[:, left_idx] | pad_wall[:, left_idx], 2, 0))
        or_ = torch.where(pad_opp[:, right_idx], 1, torch.where(pad_me[:, right_idx] | pad_wall[:, right_idx], 2, 0))

        m_raw = (m_mask.clamp(min=1) - 1) * 9 + ml * 3 + mr
        o_raw = (o_mask.clamp(min=1) - 1) * 9 + ol * 3 + or_

        my_pats = torch.where(my_act, self.val_canon[m_raw], torch.full_like(m_raw, NUM_VAL_PATS))
        opp_pats = torch.where(opp_act, self.val_canon[o_raw], torch.full_like(o_raw, NUM_VAL_PATS))

        # Scatter heat & fork line counts per empty cell
        my_lines = torch.zeros((B, SIZE), dtype=torch.float32, device=self.device)
        opp_lines = torch.zeros((B, SIZE), dtype=torch.float32, device=self.device)
        my_heat = torch.zeros((B, SIZE), dtype=torch.float32, device=self.device)
        opp_heat = torch.zeros((B, SIZE), dtype=torch.float32, device=self.device)

        win_idx_exp = self.win_cells.unsqueeze(0).expand(B, -1, -1).reshape(B, -1)  # (B, 924*6)

        m_ge2 = (my_act & (mc >= 2)).unsqueeze(2).expand(-1, -1, 6).reshape(B, -1).float()
        o_ge2 = (opp_act & (oc >= 2)).unsqueeze(2).expand(-1, -1, 6).reshape(B, -1).float()
        my_lines.scatter_add_(1, win_idx_exp, m_ge2)
        opp_lines.scatter_add_(1, win_idx_exp, o_ge2)
        my_lines = my_lines * is_empty.float()
        opp_lines = opp_lines * is_empty.float()

        mh_val = torch.where(my_act & (mc >= 4), 1.0, torch.where(my_act & (mc == 3), 0.6, torch.where(my_act & (mc == 2), 0.25, 0.0)))
        oh_val = torch.where(opp_act & (oc >= 4), 1.0, torch.where(opp_act & (oc == 3), 0.6, torch.where(opp_act & (oc == 2), 0.25, 0.0)))
        my_heat.scatter_reduce_(1, win_idx_exp, mh_val.unsqueeze(2).expand(-1, -1, 6).reshape(B, -1), reduce="amax", include_self=True)
        opp_heat.scatter_reduce_(1, win_idx_exp, oh_val.unsqueeze(2).expand(-1, -1, 6).reshape(B, -1), reduce="amax", include_self=True)
        my_heat = my_heat * is_empty.float()
        opp_heat = opp_heat * is_empty.float()

        # Global 16 features (exact match to C++ & JS)
        glob = torch.zeros((B, 16), dtype=torch.float32, device=self.device)
        m1 = (my_act & (mc == 1)).sum(dim=1).float()
        m2 = (my_act & (mc == 2)).sum(dim=1).float()
        m3 = (my_act & (mc == 3)).sum(dim=1).float()
        m4 = (my_act & (mc == 4)).sum(dim=1).float()
        m5 = (my_act & (mc == 5)).sum(dim=1).float()
        o1 = (opp_act & (oc == 1)).sum(dim=1).float()
        o2 = (opp_act & (oc == 2)).sum(dim=1).float()
        o3 = (opp_act & (oc == 3)).sum(dim=1).float()
        o4 = (opp_act & (oc == 4)).sum(dim=1).float()
        o5 = (opp_act & (oc == 5)).sum(dim=1).float()

        glob[:, 0] = (m2 / 20.0).clamp(max=1.0)
        glob[:, 1] = (m3 / 10.0).clamp(max=1.0)
        glob[:, 2] = (m4 / 4.0).clamp(max=1.0)
        glob[:, 3] = (m5 / 2.0).clamp(max=1.0)
        glob[:, 4] = ((m4 + m5) > 0).float()
        glob[:, 5] = ((my_lines >= 3).sum(dim=1).float() / 12.0).clamp(max=1.0)
        glob[:, 6] = (m1 / 40.0).clamp(max=1.0)
        glob[:, 7] = (o2 / 20.0).clamp(max=1.0)
        glob[:, 8] = (o3 / 10.0).clamp(max=1.0)
        glob[:, 9] = (o4 / 4.0).clamp(max=1.0)
        glob[:, 10] = (o5 / 2.0).clamp(max=1.0)
        glob[:, 11] = ((o4 + o5) > 0).float()
        glob[:, 12] = ((opp_lines >= 3).sum(dim=1).float() / 12.0).clamp(max=1.0)
        glob[:, 13] = (o1 / 40.0).clamp(max=1.0)
        glob[:, 14] = (stones_left == 2).float()
        glob[:, 15] = (move_counts.float() / 80.0).clamp(max=1.0)

        sl_plane = glob[:, 14].view(B, 1, 1).expand(B, N, N)
        cnn_in = torch.stack([
            is_me.float().view(B, N, N),
            is_opp.float().view(B, N, N),
            my_heat.view(B, N, N),
            opp_heat.view(B, N, N),
            sl_plane,
        ], dim=1)  # (B, 5, 19, 19)

        return cnn_in, my_pats, opp_pats, glob, is_empty


def fold_conv_bn(conv: nn.Conv2d, bn: nn.BatchNorm2d):
    w = conv.weight.detach().cpu().float()
    gamma = bn.weight.detach().cpu().float()
    beta = bn.bias.detach().cpu().float()
    mean = bn.running_mean.detach().cpu().float()
    var = bn.running_var.detach().cpu().float()
    inv_std = gamma / torch.sqrt(var + bn.eps)
    fw = w * inv_std.view(-1, 1, 1, 1)
    fb = beta - mean * inv_std
    return fw.numpy().ravel(), fb.numpy().ravel()


def pack_q8(arr: np.ndarray) -> bytes:
    arr = np.asarray(arr, dtype=np.float32).ravel()
    mx = max(1e-6, float(np.max(np.abs(arr))))
    scale = mx / 127.0
    q = np.clip(np.rint(arr / scale), -127, 127).astype(np.int8)
    return struct.pack("<f", scale) + q.tobytes()


def export_models(resnet: Connect6ResNet, nnue: Connect6NNUE, bin_path: str, js_path: str = None, meta=None):
    resnet.eval()
    nnue.eval()
    chunks = [struct.pack("<I", 0x3136434E)]  # "NC61"
    w, b = fold_conv_bn(resnet.stem_conv, resnet.stem_bn)
    chunks += [pack_q8(w), pack_q8(b)]
    for dw, dbn, pw, pbn in zip(resnet.dw_convs, resnet.dw_bns, resnet.pw_convs, resnet.pw_bns):
        w, b = fold_conv_bn(dw, dbn)
        chunks += [pack_q8(w), pack_q8(b)]
        w, b = fold_conv_bn(pw, pbn)
        chunks += [pack_q8(w), pack_q8(b)]
    chunks += [
        pack_q8(resnet.pol_conv1.weight.detach().cpu().numpy()),
        pack_q8(resnet.pol_conv1.bias.detach().cpu().numpy()),
        pack_q8(resnet.pol_conv2.weight.detach().cpu().numpy()),
        struct.pack("<f", float(resnet.pol_conv2.bias.detach().cpu().item())),
        pack_q8(resnet.val_conv.weight.detach().cpu().numpy()),
        pack_q8(resnet.val_conv.bias.detach().cpu().numpy()),
        pack_q8(resnet.val_fc1.weight.detach().cpu().numpy()),
        pack_q8(resnet.val_fc1.bias.detach().cpu().numpy()),
        pack_q8(resnet.val_fc2.weight.detach().cpu().numpy()),
        struct.pack("<f", float(resnet.val_fc2.bias.detach().cpu().item())),
    ]
    # Pattern NNUE (exclude padding row 306)
    chunks += [
        pack_q8(nnue.emb.weight.detach().cpu().numpy()[:NUM_VAL_PATS]),
        pack_q8(nnue.fc1.weight.detach().cpu().numpy()),
        pack_q8(nnue.fc1.bias.detach().cpu().numpy()),
        pack_q8(nnue.fc2.weight.detach().cpu().numpy()),
        pack_q8(nnue.fc2.bias.detach().cpu().numpy()),
        pack_q8(nnue.fc3.weight.detach().cpu().numpy()),
        struct.pack("<f", float(nnue.fc3.bias.detach().cpu().item())),
    ]
    blob = b"".join(chunks)
    with open(bin_path, "wb") as f:
        f.write(blob)

    if js_path:
        b64 = base64.b64encode(blob).decode("ascii")
        games = (meta or {}).get("games", 0)
        samples = (meta or {}).get("samples", 0)
        gpu_name = (meta or {}).get("gpu", "CUDA")
        with open(js_path, "w", encoding="utf-8") as f:
            f.write(
                f"/* Locally GPU-trained Connect6 Hybrid Model (2D Depthwise-Separable ResNet + Pattern NNUE).\n"
                f" * Trained on {gpu_name} via PyTorch CUDA + multi-generation self-play ({games} games, {samples} positions).\n"
                f" * Quantized Int8 binary: {len(blob)} bytes; Base64: {len(b64)} chars.\n"
                f" */\n"
                f"(function (root) {{\n"
                f"  'use strict';\n"
                f"  var payload = {{\n"
                f"    version: 1,\n"
                f"    arch: 'resnet4x32+nnue48',\n"
                f"    games: {games}, samples: {samples},\n"
                f"    data: '{b64}'\n"
                f"  }};\n"
                f"  root.Connect6Weights = payload;\n"
                f"  if (typeof module !== 'undefined') module.exports = payload;\n"
                f"}})(typeof self !== 'undefined' ? self : globalThis);\n"
            )
        print(f"[Export] Wrote {bin_path} & {js_path} ({len(blob)} raw bytes, {len(b64)} base64 chars)")


SAMPLE_DTYPE = np.dtype([
    ("board", np.uint8, (SIZE,)),
    ("turn", np.uint8),
    ("stonesLeft", np.uint8),
    ("moveCount", np.uint16),
    ("p1", np.int16),
    ("p2", np.int16),
    ("targetVal", np.float32),
])


def apply_symmetry_gpu(boards, p1, p2, sym_id):
    # boards: (B, 361) -> (B, 19, 19)
    b2 = boards.view(-1, N, N)
    x1, y1 = p1 % N, p1 // N
    x2, y2 = p2 % N, p2 // N
    if sym_id & 4:
        b2 = b2.transpose(1, 2)
        x1, y1 = y1, x1
        x2, y2 = y2, x2
    if sym_id & 1:
        b2 = torch.flip(b2, dims=[2])
        x1 = N - 1 - x1
        x2 = N - 1 - x2
    if sym_id & 2:
        b2 = torch.flip(b2, dims=[1])
        y1 = N - 1 - y1
        y2 = N - 1 - y2
    np1 = torch.where(p1 >= 0, y1 * N + x1, p1)
    np2 = torch.where(p2 >= 0, y2 * N + x2, p2)
    return b2.reshape(-1, SIZE), np1, np2


def train_on_gpu(resnet, nnue, opt_r, opt_n, extractor, buf, epochs, batch_size, lr_r, lr_n, device):
    boards_all = torch.from_numpy(np.ascontiguousarray(buf["board"])).to(device)
    turns_all = torch.from_numpy(np.ascontiguousarray(buf["turn"])).long().to(device)
    sl_all = torch.from_numpy(np.ascontiguousarray(buf["stonesLeft"])).long().to(device)
    mc_all = torch.from_numpy(np.ascontiguousarray(buf["moveCount"])).long().to(device)
    p1_all = torch.from_numpy(np.ascontiguousarray(buf["p1"])).long().to(device)
    p2_all = torch.from_numpy(np.ascontiguousarray(buf["p2"])).long().to(device)
    val_all = torch.from_numpy(np.ascontiguousarray(buf["targetVal"])).float().to(device)

    n_samples = len(buf)
    scaler = torch.amp.GradScaler("cuda")
    resnet.train()
    nnue.train()

    for ep in range(1, epochs + 1):
        decay = 0.5 * (1.0 + math.cos(math.pi * (ep - 1) / max(1, epochs)))
        for pg in opt_r.param_groups:
            pg["lr"] = lr_r * (0.1 + 0.9 * decay)
        for pg in opt_n.param_groups:
            pg["lr"] = lr_n * (0.1 + 0.9 * decay)

        perm = torch.randperm(n_samples, device=device)
        sum_r_val = sum_r_pol = sum_n_val = 0.0
        pol_hits = pol_cnt = 0
        steps = 0

        for start in range(0, n_samples, batch_size):
            idx = perm[start:start + batch_size]
            sym = int(torch.randint(0, 8, (1,)).item())
            bd, p1, p2 = apply_symmetry_gpu(boards_all[idx], p1_all[idx], p2_all[idx], sym)
            tr, sl, mc, tv = turns_all[idx], sl_all[idx], mc_all[idx], val_all[idx]

            cnn_in, my_pats, opp_pats, glob, is_empty = extractor.extract(bd, tr, sl, mc)

            # 1. Train 2D ResNet (Policy + Value) with AMP on RTX 3060 Tensor Cores
            opt_r.zero_grad(set_to_none=True)
            with torch.amp.autocast("cuda"):
                logits, r_val = resnet(cnn_in, glob)
                r_val_loss = F.mse_loss(r_val, tv)

                # Mask occupied cells for policy cross-entropy
                masked_logits = logits.masked_fill(~is_empty, -1e4)
                log_probs = F.log_softmax(masked_logits, dim=1)
                valid_p1 = (p1 >= 0) & (mc >= 1)
                valid_p2 = (p2 >= 0) & valid_p1
                lp1 = log_probs.gather(1, p1.clamp(min=0).unsqueeze(1)).squeeze(1)
                lp2 = log_probs.gather(1, p2.clamp(min=0).unsqueeze(1)).squeeze(1)
                pol_nll = torch.where(valid_p2, -0.5 * (lp1 + lp2), torch.where(valid_p1, -lp1, torch.zeros_like(lp1)))
                r_pol_loss = pol_nll.sum() / valid_p1.float().sum().clamp(min=1.0)
                loss_r = r_val_loss * 2.0 + r_pol_loss * 0.6

            scaler.scale(loss_r).backward()
            scaler.step(opt_r)

            # 2. Train Pattern NNUE (Value) on GPU
            opt_n.zero_grad(set_to_none=True)
            with torch.amp.autocast("cuda"):
                n_val = nnue(my_pats, opp_pats, glob)
                n_val_loss = F.mse_loss(n_val, tv)
            scaler.scale(n_val_loss).backward()
            scaler.step(opt_n)
            scaler.update()

            with torch.no_grad():
                pred_top = masked_logits.argmax(dim=1)
                hits = valid_p1 & ((pred_top == p1) | (valid_p2 & (pred_top == p2)))
                pol_hits += int(hits.sum().item())
                pol_cnt += int(valid_p1.sum().item())
                sum_r_val += float(r_val_loss.item())
                sum_r_pol += float(r_pol_loss.item())
                sum_n_val += float(n_val_loss.item())
                steps += 1

        if ep == 1 or ep == epochs or ep % 5 == 0:
            print(
                f"  [GPU Epoch {ep:2d}/{epochs}] ResNet valMSE={sum_r_val/steps:.4f} "
                f"polCE={sum_r_pol/steps:.4f} polTop1={100.0*pol_hits/max(1,pol_cnt):.1f}% | "
                f"NNUE valMSE={sum_n_val/steps:.4f}",
                flush=True,
            )


def main():
    assert torch.cuda.is_available(), "CUDA GPU not available!"
    device = torch.device("cuda")
    gpu_name = torch.cuda.get_device_name(0)
    work_dir = os.path.dirname(os.path.abspath(__file__))
    repo_root = os.path.abspath(os.path.join(work_dir, "..", ".."))
    selfplay_exe = os.path.join(work_dir, "selfplay.exe")
    weights_bin = os.path.join(work_dir, "weights.bin")
    js_out = os.path.join(repo_root, "web", "static", "js", "games", "connect6-weights.js")

    print(f"=== Connect6 GPU Training Pipeline on {gpu_name} (PyTorch {torch.__version__}) ===", flush=True)
    t_start = time.time()

    # Compile C++ selfplay engine
    cpp_src = os.path.join(work_dir, "selfplay.cpp")
    print("[Build] Compiling C++ 16-thread selfplay engine...", flush=True)
    subprocess.run(
        ["g++", "-O3", "-march=native", "-std=c++17", "-pthread", cpp_src, "-o", selfplay_exe],
        check=True,
    )

    extractor = GPUFeatureExtractor(device)
    resnet = Connect6ResNet(ch=32, blocks=4).to(device)
    nnue = Connect6NNUE(NUM_VAL_PATS, vh=48).to(device)
    opt_r = torch.optim.AdamW(resnet.parameters(), lr=3e-3, weight_decay=1e-4)
    opt_n = torch.optim.AdamW(nnue.parameters(), lr=4e-3, weight_decay=1e-4)

    n_params_r = sum(p.numel() for p in resnet.parameters())
    n_params_n = sum(p.numel() for p in nnue.parameters())
    print(f"[Model] ResNet params={n_params_r:,} | NNUE params={n_params_n:,}", flush=True)

    plan = [
        # (games, depth, tss, epochs, lr_r, lr_n, use_nn)
        (1200, 2, 4, 15, 3.0e-3, 4.0e-3, False),  # Gen 1: Bootstrap from TSS + Heuristic
        (1400, 2, 4, 15, 1.8e-3, 2.5e-3, True),   # Gen 2: GPU-ResNet + NNUE v1 self-play
        (1400, 2, 6, 20, 1.0e-3, 1.5e-3, True),   # Gen 3: GPU-ResNet + NNUE v2 + deep TSS self-play
    ]

    replay = []
    total_games = 0

    for gi, (games, depth, tss, epochs, lr_r, lr_n, use_nn) in enumerate(plan, 1):
        print(f"\n=== Generation {gi}/{len(plan)} ===", flush=True)
        sample_file = os.path.join(work_dir, f"gen{gi}.bin")
        cmd = [
            selfplay_exe, "--mode", "gen",
            "--games", str(games), "--depth", str(depth), "--tss", str(tss),
            "--seed", str(202600 + gi * 10000), "--out", sample_file,
        ]
        if use_nn:
            cmd += ["--weights", weights_bin]
        subprocess.run(cmd, check=True)

        fresh = np.fromfile(sample_file, dtype=SAMPLE_DTYPE)
        replay.append(fresh)
        buf = np.concatenate(replay)
        if len(buf) > 120000:
            buf = buf[-120000:]
            replay = [buf]
        total_games += games
        print(f"[Data] Replay buffer: {len(buf):,} positions from {total_games} games", flush=True)

        t_tr = time.time()
        train_on_gpu(resnet, nnue, opt_r, opt_n, extractor, buf, epochs, 512, lr_r, lr_n, device)
        print(f"[GPU] Trained {epochs} epochs on {gpu_name} in {time.time()-t_tr:.1f}s", flush=True)

        export_models(resnet, nnue, weights_bin, js_out if gi == len(plan) else None,
                      meta={"games": total_games, "samples": len(buf), "gpu": gpu_name})

        subprocess.run([
            selfplay_exe, "--mode", "arena", "--games", "48",
            "--depth", "2", "--tss", "6", "--seed", str(9000 + gi * 100),
            "--weights", weights_bin,
        ], check=True)

    print(f"\n=== DONE in {time.time()-t_start:.1f}s ===", flush=True)


if __name__ == "__main__":
    main()
