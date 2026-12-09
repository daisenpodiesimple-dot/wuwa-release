# Terminal fonts

`fonts.css` is a standalone optional stylesheet. The terminal loader registers downloaded font buffers itself and does not load this CSS, so it does not trigger duplicate downloads.

| File | CSS family | Source |
| --- | --- | --- |
| fangxinshu.woff2 | WuWaFangXinShu | User-provided 鸣潮字体 方新书.ttf |
| sf-pro-sc-{300,400,500}.woff2, sf-pro-sc-600.woff | WuWaIOS | Pudge1996/SF-Pro-Zh, SF Pro SC/woff2 |
| source-han-sans-sc.woff2 | WuWaSourceHanSans | Adobe Source Han Sans CN Regular |
| source-han-serif-sc.woff2 | WuWaSourceHanSerif | Adobe Source Han Serif CN Regular |

WuWaIOS registers separate static weights 300/400/500/600 from https://github.com/Pudge1996/SF-Pro-Zh/tree/main/SF%20Pro%20SC/woff2. These are Chinese subsets; missing Latin and Chinese glyphs use the terminal system fallback stack. Original WOFF/WOFF2 files are stored unchanged. Other families remain weight 400 and use browser synthesis for bold. Their WOFF2 conversions retain original character mapping and glyph sets.

Adobe sources:
- https://github.com/adobe-fonts/source-han-sans/blob/release/SubsetOTF/CN/SourceHanSansCN-Regular.otf
- https://github.com/adobe-fonts/source-han-serif/blob/release/SubsetOTF/CN/SourceHanSerifCN-Regular.otf
- License copies: source-han-sans-license.txt and source-han-serif-license.txt (SIL Open Font License 1.1).

The user-provided FangXinShu font retains its original naming and metadata. No additional license has been inferred or substituted for the user-provided font or the SF-Pro-Zh files.
