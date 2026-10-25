# 四川麻将牌面

复用本站雀蛇已自托管的 FluffyStuff / riichi-mahjong-tiles 牌面，许可 CC0 1.0。
上游：https://github.com/FluffyStuff/riichi-mahjong-tiles
许可：https://creativecommons.org/publicdomain/zero/1.0/

Man1.svg–Man9.svg：万；Pin1.svg–Pin9.svg：筒；Sou1.svg–Sou9.svg：条。
共 27 种，3:4 竖版。以静态 img 展示，无逐帧 SVG 栅格化。
目录图标复用 game-icons.net 的 domino-tiles.svg，CC BY 3.0，页脚统一署名。

## 原创角色头像（2026-09-29）

`portraits.png`：通过内置 image_gen 工具生成的原创四人角色图集，用 CSS background-position 选取四个象限；不是雀魂角色或从雀魂提取的资源。原始生成文件保留于 `/root/.codex/generated_images/01a0e3a8-f50f-7501-8a62-ad247b3b4386/exec-405159b8-a3b7-48ac-aa40-82a7a0b08e84.png`，项目消费本目录的独立副本。图集不是麻将牌面素材，不属于上面的 CC0 上游作品。

生成方式：内置 image_gen；未使用 CLI/API 密钥或外部运行时图片服务。

最终提示词：

> Create one square 1024x1024 sprite atlas with exactly four equal square head-and-shoulders portraits in a clean edge-to-edge 2x2 grid, no gaps or lettering. Polished original anime game art for a four-player mahjong table. All characters are clearly adults, fully clothed, friendly expressions, consistent elegant rendering. Top-left: short dark-haired woman, jade hairpin, ivory and teal blouse, teal background. Top-right: man with tied long navy-black hair, navy jacket, blue background. Bottom-left: auburn-haired woman, coral shawl, amber background. Bottom-right: silver-haired man with glasses, dark plum jacket, purple background. Each face centered in its quadrant for use as a small square avatar. No recognizable existing characters, logos, words, playing cards, or mahjong tiles.

新增 UI 图标 fullscreen.svg / volume-mute.svg 来自 Bootstrap Icons 1.11.3（MIT），存于公共 vendor 目录并以 mask 使用。

## 全女性角色修订（2026-09-29）

按用户要求，通过内置 image_gen 编辑原图集：保留左侧两位女性，将右侧两位改为成年女性。最终项目文件仍为 `web/static/img/mahjong/portraits.png`。生成原件为 `/root/.codex/generated_images/01a0e3a8-f50f-7501-8a62-ad247b3b4386/exec-a5f391e8-4ab0-4361-a7f6-2870fdd3e055.png`；未使用 CLI/API。

最终编辑提示词：

> Edit this original four-portrait sprite atlas. Keep the exact 2x2 equal-quadrant edge-to-edge layout and polished anime illustration style. Keep the top-left dark-haired adult woman and bottom-left auburn-haired adult woman unchanged. Replace the top-right man with an elegant adult woman with long navy-black hair, blue floral hair ornament and navy Chinese-inspired blouse against the same blue background. Replace the bottom-right man with an elegant adult woman with long silver hair, delicate glasses and a plum Chinese-inspired blouse against the same purple background. All four characters must be clearly adult women, fully clothed, friendly and individually distinct. Center each face within its quadrant for a small square game avatar. No text, no logos, no borders or gaps, no existing franchise characters.
