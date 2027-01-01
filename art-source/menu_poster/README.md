# 幸福里 404 · 雨夜抄表

[印刷底图](rain_1999.png) 由内置 imagegen 生成，1672 × 941。采用陈默背影、旧帆布包、抄表板和铁壳手电，未使用人物三视图或先前的脸部特写作参考。此构图只用于主菜单，片头第三、四幕保持原有第一人称视角。

[动态预览](../../docs/screenshots/ue5_menu_rain.mp4) · [菜单说明](../../docs/UE5_UI.md#主菜单) · [UE 装配](../../ue5-demo/scripts/menu_poster.py) · [雨幕着色器](../../ue5-demo/scripts/menu_poster.ush)

## 重新构图时需要同步的位置

坐标以原图左上角为原点，右下角为 (1, 1)。菜单上的按钮和标题独立绘制。先将鼠标与画面像素映射到同一张底图，再计算感应范围。换图时同步调整着色器里的几个位置，并复核验收脚本的采样区域。

| 位置 | 横向 | 纵向 | 动效 |
| --- | ---: | ---: | --- |
| 亮红窗户 | 0.477 | 0.383 | 悬停时灯光暗下，窗内黑影隐入暗处 |
| 陈默身后 | 0.956 | 0.373 | 红窗或右侧被注视时，雨雾里透出冷光 |
| 屋檐灯泡 | 0.476 | 0.120 | 暖光轻微起伏 |
| 手电灯头 | 0.894 | 0.921 | 前景反光随距离改变 |

## 本版底图的原始生成提示词

```text
Compose ONE stunning original textless widescreen key art photograph, landscape 16:9 full bleed. Prestige East Asian supernatural psychological horror film teaser poster, quiet and intensely frightening, domestic mainland China in 1999. The art direction is a singular haunting album cover, ICONIC TWO-SCALE DOUBLE EXPOSURE IN WET GLASS, tactile, grounded, grave, exquisite cinematic chiaroscuro. No titles, no lettering, no border, no logos. NO video game imagery, NO render or illustration, NO cartoon. This is an actual live-action film photograph with swept rainy night atmosphere shot on a 35mm lens.

Precise, striking composition with a broad EMPTY left third (0%-36% of the width), almost pitch-black deep petrol green, just the softest rain haze, reserved negative space for typography which you will NOT add. All strong elements are to the RIGHT of x 37%. Eye travels from a lone young 23-year-old Chinese male electrical meter reader in the foreground on the right third (center x 70%, head at 30% down, body to bottom edge), to a small luminous scarlet window set in the crumbling building in the middle (x 50%, y 44%), then to a hidden apparition. The man is the clear emotional subject, seen FROM BEHIND in a striking tense three-quarter rear medium-long knees-up portrait, substantial scale, nearly silhouette, arms down, head tilted slightly up and to the left watching the window above. NO visible face. His damp black hair natural short and unkempt, dark ink-blue well-worn 1990s Chinese cotton work jacket with turned-up collar, wet folds, a single old khaki canvas satchel strap slanting across his back. Absolutely no face mask or red vest, no hat, no writing or number on him. His left hand at his side curls naturally around the top of a narrow well-used wooden clipboard with a yellowing paper meter ledger, his other hand holds an old ribbed silver iron flashlight pointed slightly downward in the mist, a thin tungsten glow. Backlit cold light sharply outlines his hair, rain-soaked shoulders and the clipboard. Include both hands naturally. He's a real vulnerable young worker alone on a terrible night.

Looming diagonally from the low middle to the upper right is the wet weathered facade of a condemned old Chinese concrete workers' tenement, open corridors, rusty metal railings, broken window panes, a few hanging old clothes, sagging power lines. Clearly readable sloped perspective, realistic fine architecture. Amid almost completely unlit apartments just ONE window glows a glistening saturated BLOOD RED at x 50%, y 44%, with a very small pitch-dark silhouette of a still long-haired woman against it. Its light reflects in rain. Uncanny second read: in the black rain and mist at the FAR RIGHT EDGE behind his right shoulder there is the barely discernible, unnaturally tall and gaunt silhouette of a second woman with streaming black hair, head bowed, NOTHING of her face visible, isolated from his silhouette by a slender vertical strip of pale mist. Seen only if one looks carefully. Do not add another man.
Cold silvery celadon moonlight and deep desaturated teal shadows, the one blood-red window, minimal aged tungsten glow, long thin backlit rain streaks, a few droplets on glass, atmospheric halo in wet mist. Deep blacks with nuanced luminous textures. Gorgeously composed layers, dreadful visual tension, refined analog film grain, clean cinematic contrast. Make it moody but legible. NO GORE. No typography or words or labels anywhere, no black bands. Nothing important on the left third.
```
