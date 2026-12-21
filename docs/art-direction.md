# 言景町插画规范 · A 动画风

词卡采用明亮的日系手绘动画风。以[第一组左上角的「電車」](../src/art/group-01.png)为色彩和笔触参照。海边的光、玻璃上的倒影、雨夜的暖灯都可以保留。先让人看清目标物或动作，再用周围环境补足例句。

## 画面与词义

| 场景 | [初遇小镇](../src/art/group-01.png) | [沿街漫步](../src/art/group-02.png) |
| --- | --- | --- |
| 海边车站 | 電車 · 突出沿海行驶的绿白电车 | 駅 · 显示站房、时钟、站台和铁轨 |
| 街角咖啡馆 | コーヒー · 窗边一杯冒热气的黑咖啡 | 窓 · 窗扇向外打开，露出海面 |
| 雨中小巷 | 傘 · 一把红伞撑在行人头顶 | 雨 · 移开伞，表现雨丝和水洼中的涟漪 |
| 午后图书馆 | 本 · 桌上摊开的图鉴 | 読む · 按「寝る前に本を読む」转到卧室，人物低头看书 |
| 暖帘拉面店 | ラーメン · 面条、溏心蛋和叉烧 | 箸 · 筷架上清晰分开的两根筷子 |
| 夏夜花火 | 花火 · 绽放的烟花占据画面 | 空 · 大面积蓝天和晚霞，烟花留在远处 |

[第三、四组与「手間」的图意、提示词和局限](art-pilot.md)另有记录。独立配图覆盖 25/96。图鉴和其余 71 个词使用[六幅共用场景](../public/scenes.png)。背景能提供语境，不能用于单独判定这些词的意思。图中远近与例句并非逐字对应，例如「空」里烟花只占天空的一小部分。避免据此出考查「大きい」的看图题。

## 绘制和接入

1. 先读[词条和例句](../src/words.json)。用一句话说清画面中谁在做什么。动作词要能看到动作的发起者、方向和对象。易混词尽量用同一个地点和视角，变化集中在关键区别上。
2. 统一细线、清晰轮廓、明亮的固有色和有层次的光影。用冷暖关系和透视呈现同一座小镇。装饰放在边缘，避开目标物。画内不加文字、标签、标志或水印。
3. 每组六幅方图，横向三列、纵向两行，逐行排列，不留边框。保留原始 PNG，当前每格 512 × 512 像素。为横屏裁切留出空间，检查主角是否会被左下角地点或右下角放大按钮遮挡。
4. 在 [catalog.json](../src/art/catalog.json) 记录图集文件名、SHA-256 和按格位排列的词条 ID、替代文字。用 `focusX` 和 `focusY` 指定裁切锚点，范围 0～100，默认居中。例句临时转场时可用 `location` 改写图上的地点，不改变词库归类。暂不使用的格位填 `null` 保留原位置，该词沿用场景图。
5. 在 [styles.css](../src/styles.css) 用 `data-sheet` 选择器引用 PNG 的相对路径。网站按需加载图集，单文件版内联图像。同步更新[覆盖测试](../tests/art.test.ts)和素材记录，运行 `npm test`、`npm run build`、`npm run portable`。
6. 单独补图或修改一词时，使用[素材工作台](STUDIO.md)导入方形 PNG。核对候选和原图，再入库到 `src/art/singles`。同词有单图时优先使用单图，其他格位不变。
7. 隐藏词头辨认图意，检查动作、物体数量、手指与道具。复查主图、缩略图、放大图，特别检查宽度 390、720 和 721 像素。核对退回场景图时的表现，断网打开单文件版验证。自动检查只能确认图集与索引一致。

## 生成和复核记录

下表记录最初两组正式词图。两个图集都用 OpenAI 内置 ImageGen 参考图模式，以项目自制四格试样左上角的 A 图作风格参考。下方保留实际提示词。后续可直接使用第一组中的「電車」作参照。工具未返回具体模型名称，未使用外部付费 API。订阅消耗和人工复核时长未测量。署名与再分发方式见[内容许可](../CONTENT_LICENSE.md)。

| 文件 | 生成次数 | 采用 | 画面检查 |
| --- | --- | --- | --- |
| src/art/group-01.png | 1 | 6 格 | 确认电车、咖啡、红伞、书、拉面与烟花，调整红伞等画面裁切 |
| src/art/group-02.png | 1 | 6 格 | 核对站台、窗扇、雨丝、阅读动作、成对的筷子和天空，调整窄屏焦点 |

### 第一组提示词

```text
Use case: illustration-story. Create ONE production-ready illustration atlas for a Japanese vocabulary app. Output MUST be a LANDSCAPE 3:2 rectangle with THREE columns and TWO rows of SIX DIFFERENT equal SQUARE paintings, hard cuts exactly at x=1/3, x=2/3 and y=1/2. Each painting is full bleed to its own square. NO padding, NO gutters, NO frame, NO text, NO letters, NO signs, NO logos or watermark in any of the six panels. No shared elements crossing seams. Keep all key subjects near the central 60% height of each panel to survive cropping on phone screens.
Use ONLY THE TOP LEFT train painting of the reference as the style anchor across all six paintings. Ignore the other three reference styles entirely. Rich luminous contemporary Japanese hand-painted anime feature film background art, crisp fine cel contours, clear saturated blue skies, soft gleaming reflected light, delicately traced objects, lively dappled sunlight, fine painted atmospheric depth, lively warm highlights and cool shadow details. Colorful high fidelity animation stills, cinematic and nostalgic. No retro prints, no paper textures, no watercolor, no 3D, no photography. The same Japanese seaside town. One unmistakable subject in each square.
TOP LEFT: Reproduce the top-left reference painting very closely: a big emerald green and pale cream Japanese vintage electric train, two lit round headlights, windows with reflections of pink flowers, overhead pantograph and wire, front three quarter view on the coastal tracks, coming towards us, brilliant azure sea and distant green headland on the left, luminous blue sky, pink cherry blossoms only framing the top right. The train is clearly dominant.
TOP MIDDLE: The unmistakable closeup of a white porcelain coffee cup filled with dark freshly brewed black coffee with a few golden crema bubbles, handle, saucer, a wisp of steam, on a sunlit wooden table by a cafe window, distant foliage and green glass. A few roasted beans. Warm shafts of light. Coffee, no milk foam.
TOP RIGHT: One striking open vermilion Japanese umbrella centered in a blue rainy old Japanese lane, carried by an adult woman in light cream coat seen from behind; wet paving with warm storefront reflections. The whole red umbrella canopy centered, the dominant object.
BOTTOM LEFT: A single big open illustrated hardcover book angled on a rich walnut desk, slightly curling ivory pages, red ribbon bookmark. Light through library windows in background. No lettering; a few tiny botanical drawings on pages. The open book is the star.
BOTTOM MIDDLE: Extreme appetizing closeup of one ceramic bowl of Japanese shoyu ramen, visible wavy golden ramen noodles in clear brown broth, soft-boiled halved egg with orange yolk, sliced pork, chopped scallion and dark nori, gentle steam, warm amber ramen shop background.
BOTTOM RIGHT: Huge spectacular golden, pink and blue fireworks radiating, dominating the center of a deep blue night sky over the dark coastal town. Festival lanterns much smaller at the edges, sparkling firework reflections in a river below. Dramatic joy and luminous color.
```

### 第二组提示词

```text
Use case: illustration-story. Create ONE production-ready illustration atlas for a Japanese vocabulary app. Output MUST be a LANDSCAPE 3:2 rectangle with THREE columns and TWO rows of SIX DIFFERENT equal SQUARE paintings, hard cuts exactly at x=1/3, x=2/3 and y=1/2. Each painting is full bleed to its own square. NO padding, NO gutters, NO frame, NO text, NO letters, NO signs, NO logos or watermark in any of the six panels. No shared elements crossing seams. Keep all key subjects near the central 60% height of each panel to survive cropping on phone screens.
Use ONLY THE TOP LEFT train painting of the reference as the style anchor across all six paintings. Ignore the other three reference styles entirely. Rich luminous contemporary Japanese hand-painted anime feature film background art, crisp fine cel contours, clear saturated blue skies, soft gleaming reflected light, delicately traced objects, lively dappled sunlight, fine painted atmospheric depth, lively warm highlights and cool shadow details. Colorful high fidelity animation stills, cinematic and nostalgic. No retro prints, no paper textures, no watercolor, no 3D, no photography. The same Japanese seaside town. One unmistakable subject in each square.
TOP LEFT: A picturesque small Japanese seaside railway STATION seen from the tracks, angle across the rails. Show the entire recognizable station: a small wooden ticket office attached to a long covered railway platform, a round station clock, a bench, the yellow tactile strip, rails crossing the foreground, sparkling turquoise sea just behind the platform, blue sky and sunny clouds. The station and the platform are the unmistakable subject, no train blocking it.
TOP MIDDLE: A beautiful wood-framed wide double casement WINDOW standing open in a sunny Japanese cafe. Close interior view of the entire window, both glass panels and handles clearly visible opening outward, thin white curtain fluttering, green tree leaves and blue sky outside. The window centered and dominant. No people or table.
TOP RIGHT: RAIN itself: torrential falling rain visible as individual long delicate streaks in front of a deep blue traditional Japanese shopping lane, droplets striking the surface of a big puddle making small splashes and concentric ripples, warm reflections in wet cobblestones, atmospheric. No person, no umbrella.
BOTTOM LEFT: READING: medium side profile of an expressive Japanese adult woman with short dark brown hair wearing light blue cotton pajamas, sitting up in bed in her cozy apartment at night, eyes clearly focused down on a small open green hardcover book she holds in her hands just below her face. Warm bedside lamp, navy night outside the window. Face and book together in middle of frame, unmistakably reading.
BOTTOM MIDDLE: Exactly ONE PAIR of two identical long slender dark red lacquered Japanese chopsticks, straight and parallel, clearly separate from each other, both full lengths visible, resting diagonally left to right on one tiny white ceramic chopstick rest on a sunlit honey wood ramen counter. Bold clean close-up of the chopsticks as the subject with natural contact shadows and fine golden highlights. No hands, no food, no other utensils.
BOTTOM RIGHT: The SKY itself. Glorious high wide expanse of rich cobalt summer evening sky with luminous peach and pink cumulus at the horizon, stars appearing, a single comparatively small pale gold firework in the open sky as a secondary accent. Very low horizon of distant rooftops along the bottom edge and a few silhouetted wires. Over 90 percent open sky. Do not make the firework big.
```

## 原版场景插画

先验证场景能否帮助记忆。第一张图以六个生活场景为单位，按行优先排列。首词与画面主体直接对应，同场景其余词只共享语境，不能用该图判定这些词的唯一答案。首版不将共用背景计为独立词图。

### 生成与复核

| 文件 | 工具 | 调用次数 | 结果 | 费用与复核时长 |
|---|---|---|---|---|
| public/scenes.png | OpenAI 内置 imagegen，未指定模型 | 1 | 六格构图和主体可辨，保留首稿 | 实际订阅折算费用及人工复核分钟数未取得 |

原图使用一张 3 × 2 图集，以 CSS 定位各格。不将路牌或背景装饰当作日语教材。后续逐义项配图优先考虑容易混淆的动作，审核时隐藏词头，请标注者指出动作及其主客体。

### 场景图集提示词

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
