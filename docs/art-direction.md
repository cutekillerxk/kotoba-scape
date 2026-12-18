# 言景町插画样本

先验证场景能否帮助记忆。第一张图以六个生活场景为单位，按行优先排列。首词与画面主体直接对应，同场景其余词只共享语境，不能用该图判定这些词的唯一答案。首版不将共用背景计为独立词图。

## 生成与复核

| 文件 | 工具 | 调用次数 | 结果 | 费用与复核时长 |
|---|---|---|---|---|
| public/scenes.png | OpenAI 内置 imagegen，未指定模型 | 1 | 六格构图和主体可辨，保留首稿 | 实际订阅折算费用及人工复核分钟数未取得 |

原图使用一张 3 × 2 图集，以 CSS 定位各格。不将路牌或背景装饰当作日语教材。后续逐义项配图优先考虑容易混淆的动作，审核时隐藏词头，请标注者指出动作及其主客体。

## 原始提示词

```text
Use case: illustration-story. Single asset for KotobaScape, a panoramic Japanese illustrated story atlas sprite. A landscape 3:2 canvas divided into exactly six equal SQUARE paintings, in an extremely precise rectangular grid of THREE columns and TWO rows, full bleed edge to edge with zero margins, zero dividers or gutters. Hard cuts at 1/3, 2/3 width and exactly 1/2 height. Each panel must be a complete, separate carefully composed square scene, subjects centered so they work when slightly cropped. No typography anywhere. The six scenes of one day in a Japanese seaside town:
TOP LEFT (essential): striking vintage emerald green and pale cream Enoden tram clearly visible in the near foreground in front 3/4 view approaching camera, centered, track curving into distance, sparkling turquoise ocean and coastal Japanese village behind on left, fluffy cumulus clouds, bright saturated blue sunny sky, delicate pink cherry blossom branches framing upper right; golden yellow railroad signal on left. This hero picture must be gorgeous.
TOP MIDDLE: bright cozy sunlit wooden Japanese coffee shop, a prominent white ceramic cup of coffee on a saucer in foreground beside a window, small plant, rays of amber light on wood table with soft leaf shadows, green foliage beyond.
TOP RIGHT: Japanese traditional shopping alley in soft indigo blue rain, back view of one young adult woman carrying an eye-catching bright vermilion red umbrella as she walks away down the street, warm reflections in puddles.
BOTTOM LEFT: open book on a handsome oak desk in sunlit old Japanese library, stacks of books, green reading lamp, bright window, rows of bookshelves receding, no legible text.
BOTTOM MIDDLE: steaming bowl of Japanese shoyu ramen centered, eggs, scallions, pork and nori carefully drawn, inside a warm orange lantern lit ramen bar, close-up.
BOTTOM RIGHT: splendid blue hour summer festival fireworks blooming gold and pink over a deep indigo seaside Japanese town and river, red paper lanterns and tiny distant silhouettes in yukata below.
One unified hand-painted Japanese travel poster series, nostalgic contemporary anime background painting in delicate gouache watercolor, beautiful editorial illustration, richly detailed, saturated but harmonious, fine precise contours and textured brush grain, natural glowing light and depth, high color contrast, expressive cloud shapes. No labels, writing, legible signs, frames, logos, letters or watermarks. No borders at all.
```
