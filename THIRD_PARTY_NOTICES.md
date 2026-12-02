# Third-party components

- [shadcn/ui](https://github.com/shadcn-ui/ui), MIT. UI sources in `src/components/ui/` were installed with the official shadcn CLI (new-york, Radix, Lucide). Original copyright: shadcn.
- [Radix Primitives](https://github.com/radix-ui/primitives), MIT.
- [Lucide](https://github.com/lucide-icons/lucide), ISC.
- [dnd-kit](https://github.com/clauderic/dnd-kit), MIT.
- [Lobe Icons](https://github.com/lobehub/lobe-icons), MIT, Copyright LobeHub. Each brand's SVG icon and color constants are imported directly; the rounded avatar is drawn by this app. Brand marks remain the property of their owners.
- [html-to-image](https://github.com/bubkoo/html-to-image), MIT.
- `src/lib/hanzi.ts` (character table for share links): membership and order derived from 通用规范汉字表 (2013, an official State Council document) and GB 2312, both read from the [Unicode Unihan database](https://www.unicode.org/charts/unihan.html) 18.0 (kTGH, kGB0), [Unicode License v3](https://www.unicode.org/license.txt).

Model names, release dates and Intelligence Index scores are sourced from public Artificial Analysis pages (model releases and LLM leaderboard). See `src/data/models-source.json` for source URLs, the flagship rule and collection date.
