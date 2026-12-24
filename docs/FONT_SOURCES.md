# 《幸福里 404》开源字体来源与授权台账

本项目所有内嵌艺术字体均采用 **SIL Open Font License 1.1 (OFL-1.1)** 免费可商用开源字体，经 `fontTools` 本地子集化为紧凑 `.woff2` 随应用离线打包，运行时**零第三方 CDN 请求**。

---

## 1. 走廊墙面油漆毛笔艺术体：`WallPaintBrush.woff2`

- **文件路径**：`src/assets/fonts/WallPaintBrush.woff2`（约 `108.4 KiB`，416 个字形，真 `wOF2` Brotli 压缩）
- **原字体全称**：**Zhi Mang Xing / 钟齐志莽行书**（`ZhiMangXing-Regular.ttf`）
- **作者 / 版权方**：The Zhi Mang Xing Project Authors（钟齐字库 · 志莽）
- **授权协议**：**SIL Open Font License 1.1 (OFL-1.1)**（允许免费商用、修改、嵌入与子集化；完整协议文本归档于 `src/assets/fonts/OFL-ZhiMangXing.txt`）
- **官方来源链接**：
  - Google Fonts 主页：<https://fonts.google.com/specimen/Zhi+Mang+Xing>
  - Google Fonts 官方 GitHub 仓库 TTF：<https://github.com/google/fonts/blob/main/ofl/zhimangxing/ZhiMangXing-Regular.ttf>
  - 官方许可证原文：<https://github.com/google/fonts/blob/main/ofl/zhimangxing/OFL.txt>
- **用途**：1F–7F 全楼走廊方向指引（`directional`）与楼层入口刷墙大字（`floor_stencil`），通过 `src/scene/corridorTextures.ts` 的 `FontFace('WallPaintBrush', ...)` 离线加载，配合手绘油漆大箭头、粗刷拉丝、油漆长流痕与干裂剥落工艺，在 270p 粗像素下呈现巨大、狂放、一眼可读的 1999 筒子楼墙面涂刷字。
- **子集化说明**：使用 `fontTools.subset`（`flavor="woff2"`, `hinting=False`, `layout_features=["*"]`）覆盖 1F–7F 全部墙字、房号、配电/水房/录像带空间引导汉字及 `0–9` / 大写字母 / 常用标点；方向箭头与分隔圆点由 Canvas 2D 手绘油漆笔触直接绘制。

---

## 2. 标题与加载落款毛笔体：`MaShanZheng-title.woff2`

- **文件路径**：`src/assets/fonts/MaShanZheng-title.woff2`（约 `8.8 KiB`）
- **原字体全称**：**Ma Shan Zheng / 马善政毛笔楷书**（`MaShanZheng-Regular.ttf`）
- **作者 / 版权方**：The Ma Shan Zheng Project Authors
- **授权协议**：**SIL Open Font License 1.1 (OFL-1.1)**（完整协议文本归档于 `src/assets/fonts/OFL-MaShanZheng.txt`）
- **官方来源链接**：
  - Google Fonts 主页：<https://fonts.google.com/specimen/Ma+Shan+Zheng>
  - Google Fonts 官方 GitHub 仓库 TTF：<https://github.com/google/fonts/blob/main/ofl/mashanzheng/MaShanZheng-Regular.ttf>
- **用途**：标题页「幸福里 404」主视觉标题与片头加载落款文字。
