# 标题毛笔字体说明（Ma Shan Zheng）

- 字体：**Ma Shan Zheng / 马善政毛笔楷书**，作者 The Ma Shan Zheng Project Authors。
- 许可：**SIL Open Font License 1.1**（可免费商用、可嵌入、可子集化；完整许可见同目录 `OFL-MaShanZheng.txt`）。
- 来源：Google Fonts / google/fonts 仓库 `ofl/mashanzheng/MaShanZheng-Regular.ttf`（下载后本地打包，运行时**不请求任何 CDN**）。
- 本项目产物：`MaShanZheng-title.woff2`，用 fonttools `pyftsubset` 子集化为标题与加载落款所需字形
  （幸福里404夜间抄表守则封存待拆小外套倾力之作-），体积约 8.8 KB。
- 重新生成命令（仓库根目录）：

  ```bash
  pyftsubset MaShanZheng-Regular.ttf \
    --text="幸福里404夜间抄表守则封存待拆小外套倾力之作-" \
    --flavor=woff2 \
    --output-file=src/assets/fonts/MaShanZheng-title.woff2 \
    --no-hinting --layout-features='*'
  ```

- 用途：标题页「幸福里 404」主视觉（SVG 文字 + 墨迹滤镜）与入场加载界面落款「小外套 - 倾力之作」。
  若新增标题用字，需要把对应汉字补进 `--text` 后重新子集化。
