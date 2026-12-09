# Terminal fonts

`fonts.css` is a standalone optional stylesheet. The terminal loader registers downloaded font buffers itself and does not load this CSS, so it does not trigger duplicate downloads.

| File | CSS family | Source |
| --- | --- | --- |
| fangxinshu.woff2 | WuWaFangXinShu | User-provided 鸣潮字体 方新书.ttf |
| super-pingfang.woff2 | WuWaIOS | User-provided SuperPingFangV1.ttf |
| source-han-sans-sc.woff2 | WuWaSourceHanSans | Adobe Source Han Sans CN Regular |
| source-han-serif-sc.woff2 | WuWaSourceHanSerif | Adobe Source Han Serif CN Regular |

All files are Regular, weight 400. Bold text uses browser synthesis. WOFF2 conversion retains each original character mapping and glyph set.

Adobe sources:
- https://github.com/adobe-fonts/source-han-sans/blob/release/SubsetOTF/CN/SourceHanSansCN-Regular.otf
- https://github.com/adobe-fonts/source-han-serif/blob/release/SubsetOTF/CN/SourceHanSerifCN-Regular.otf
- License copies: source-han-sans-license.txt and source-han-serif-license.txt (SIL Open Font License 1.1).

The two user-provided fonts retain their original naming and metadata. Their origin is recorded above; no additional license has been inferred or substituted. SuperPingFangV1 is the supplied version and is not identified here as an unmodified Apple font.
