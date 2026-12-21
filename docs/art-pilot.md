# 第三、四组与「手間」的插画记录

[返回插画规范](art-direction.md) · [图集索引](../src/art/catalog.json) · [单张记录](../src/art/singles.json)

使用 OpenAI 内置 ImageGen 的参考图模式，以本项目[第一组图集](../src/art/group-01.png)为风格参照。三次生成均直接保存原始 PNG。图集分别包含六个独立画面，「手間」则通过素材工作台的单张流程入库。本批未调用外部付费绘图 API。未记录订阅额度消耗和人工成本。三次生成不足以推算大规模生产的通过率。

| 场景 | [第 3 组 · 日常片段](../src/art/group-03.png) | [第 4 组 · 小镇拾趣](../src/art/group-04.png) |
| --- | --- | --- |
| 海边车站 | 海　从窗边望向海面 | 乗る　背包乘客面朝车内迈进车门 |
| 街角咖啡馆 | 店　晨光中的水果店 | 甘い　蛋糕上洒落的糖粉与方糖 |
| 雨中小巷 | 赤い　用两侧灰伞衬出红伞 | 道　笔直通向海边的道路 |
| 午后图书馆 | 図書館　书架间一起学习的朋友 | 借りる　读者从管理员手中接过两本书 |
| 暖帘拉面店 | 食べる　父亲把半颗蛋送到嘴边 | おいしい　食客满足的笑脸 |
| 夏夜花火 | 夜　河边的手持烟花 | 音　听众侧头望向正在敲鼓的人 |

[「手間」单图](../src/art/singles/food-16.png)用备好的食材、需要反复撇沫的汤锅和窗外暮色来表现费工夫的过程。词条例句为「このスープは作るのに手間がかかる。」工作台记录的是自动初检，未经过学习者盲测。

## 图意边界

- 「乗る」需要看清人面向车内以及脚跨过门槛。小屏幕为整组保留更多垂直空间，避免只剩车门和背包。
- 「借りる」和「貸す」可能对应同一幅画。对照例句要指明说话人和物品流向。辨析题用自行车替代图书，检验能否迁移。
- 糖、表情、鼓槌和汤锅可以提示「甘い」「おいしい」「音」「手間」。单凭静止画面很难排除其他合理解释，答题时隐藏原图。

## 实际生成提示词

### 第三组

```text
Use case: illustration-story. Draw a NEW single production sprite atlas for six Japanese study cards set in one small seaside town. Use the uploaded image as a reference for the EXACT same layout and painting style ONLY. Replace EVERY scene with a new story as specified below. It must be a landscape 3:2 canvas, exactly THREE COLUMNS and TWO ROWS with six full-bleed separate square illustrations, uniform in size, no gutters, no frames, touching at exactly 1/3 width and 2/3 width and half height. Clear perfectly straight cuts, no subjects crossing between paintings. No titles, text, captions, letters, readable signage, logos, comic effects, numbers or watermarks anywhere.
A luminous contemporary Japanese hand-drawn anime feature film background style. Precise cel animation contours, beautiful blue reflected light, clear colors, warm highlights, fine painterly details on foliage, delicate highlights on glass. Maintain the visual richness of the reference's emerald train painting. Make the main subject boldly legible. Place the essentials of each scene near the middle of its own square so slight horizontal crops still work. If people appear use correct simple anatomy and natural hands.
TOP LEFT — the SEA. A view of an immense brilliant blue ocean through a big Japanese train window, the edges of the window and windowsill are only a thin frame at the margins, blue water occupies most of the picture, sparkles on waves, a tiny white sailboat, a distant green headland and a high summer sky. Not a train exterior.
TOP MIDDLE — a SHOP. Street view of one inviting little Japanese wooden corner shop on the way to the station, green striped awning, door open, baskets of fruit, early morning light. The entire friendly storefront is the central subject. Absolutely no printed signs.
TOP RIGHT — RED. On an overcast rainy day show a vivid, unmistakably bright red umbrella in the middle of two identical pale cool-grey umbrellas, all three open over pedestrians seen from slightly above and behind on the same rain-soaked lane. Make the bright red color the one striking difference. The umbrella in the center is the ONLY object that is red, other colors restrained blue-grey. Keep the canopies in the central horizontal band.
BOTTOM LEFT — LIBRARY. Wide atmospheric interior of a Japanese public library, high rows of bookshelves, sunlight from tall arched windows, two college-age friends studying together at the same library table in the middle distance. A library establishing shot.
BOTTOM MIDDLE — TO EAT. Medium close-up of a friendly middle-aged Japanese father with short dark hair and rectangular glasses in a warm ramen shop. The man is actively taking a bite of half of a boiled egg, with an egg yolk, from a ramen soup spoon raised to his open mouth. Keep his face, the egg in the spoon just touching his lips, and the full bowl of ramen clearly visible. Natural single right hand and a single short-handled spoon.
BOTTOM RIGHT — NIGHT. A group of three friends in summer clothing playing with small handheld sparklers outside on the riverside at night, seen as figures against a vast dark navy night sky with a bright crescent moon and stars, little scattered distant town lights reflected on the river. Brilliant fireflies. No aerial fireworks.
```

### 第四组

```text
Use case: illustration-story. Draw a NEW single production sprite atlas for six Japanese study cards set in one small seaside town. Use the uploaded image as a reference for the EXACT same layout and painting style ONLY. Replace EVERY scene with a new story as specified below. It must be a landscape 3:2 canvas, exactly THREE COLUMNS and TWO ROWS with six full-bleed separate square illustrations, uniform in size, no gutters, no frames, touching at exactly 1/3 width and 2/3 width and half height. Clear perfectly straight cuts, no subjects crossing between paintings. No titles, text, captions, letters, readable signage, logos, comic effects, numbers or watermarks anywhere.
A luminous contemporary Japanese hand-drawn anime feature film background style. Precise cel animation contours, beautiful blue reflected light, clear colors, warm highlights, fine painterly details on foliage, delicate highlights on glass. Maintain the visual richness of the reference's emerald train painting. Make the main subject boldly legible. Place the essentials of each scene near the middle of its own square so slight horizontal crops still work. If people appear use correct simple anatomy and natural hands.
TOP LEFT — TO BOARD A TRAIN. Side view from behind of ONE young adult commuter in a light shirt, navy trousers, tan backpack, one foot still on platform, the other stepping INTO the open doorway of a waiting green and cream commuter train. Clear direction INTO the train, wide open doors, bright view of warm wooden seats inside carriage, rail platform with yellow tactile strip. Keep the threshold and step visible; no one going out.
TOP MIDDLE — SWEET. An irresistible slice of strawberry cream shortcake, glistening strawberry glaze and very visible falling dusting of white powdered sugar. Cake and the powdered sugar falling onto it are the subject, a few sugar cubes next to plate in soft amber morning light, the same cafe by a sunlit window. Do not show a coffee cup.
TOP RIGHT — STRAIGHT ROAD. A beautiful long straight paved road in the coastal village, perspective with a strong central vanishing point going straight into the distance, little traditional houses with tiled roofs, hydrangeas, wooden telephone poles and glistening wet pavement after rain. The road fills the central lower half of the scene, clear open path, no turns and no road signs.
BOTTOM LEFT — BORROWING TWO BOOKS. Waist-up scene in the same sunny wooden library, in profile. On the LEFT side of the counter a female librarian with a small blank lanyard badge smiles and hands a neat stack of EXACTLY TWO closed books (one green, one orange) toward an adult male reader in a navy blue shirt and backpack on the RIGHT, who reaches to receive them. Neat correctly proportioned hands, books centered between both people. Shelves in soft focus behind. No writing.
BOTTOM MIDDLE — DELICIOUS. A young adult Japanese woman with a short brown bob and a light green shirt, eyes closed, cheeks blushing, savoring a bite with a delighted satisfied smile over a steaming bowl of ramen. Medium close up at the warm ramen counter. Emphasize the joyful savoring expression, not the bowl alone. No hands near her face.
BOTTOM RIGHT — SOUND. Blue-hour Japanese summer festival. Large warm brown taiko drum on a stand and a Japanese festival drummer in an indigo happi coat hitting the drumhead with a wooden drumstick in the middle distance. A young adult woman near the right foreground is turned to listen toward the drum. Glowing lanterns. The drum and action are clear. No musical symbols, no comic effects or written characters.
```

### 单图「手間」

```text
为《言景町》制作一幅日语词卡插画。只输出一张 1:1 正方形、无边框的 PNG，建议 1024 × 1024。
目标词「手間」　てま　工夫，时间和精力
例句「このスープは作るのに手間がかかる。」　做这道汤很费工夫。
请根据例句表现这个义项。动作需要清晰的主语、方向和对象。主体位于画面中部，适应手机横向裁切。
参考 src/art/group-01.png 左上角「電車」的日系手绘动画风。保持海边小镇的自然光影、清晰细线、通透色彩和冷暖层次。装饰让开主体，左下角和右下角预留界面空间。
不要出现任何文字、数字、标志、水印或拼图分隔线。
This is ONE painting only, unlike the multi-panel reference. Capture the sustained EFFORT needed to make broth in a Japanese ramen kitchen. A middle-aged Japanese chef in a navy work shirt, a towel tied around his head, with a focused, slightly weary expression and a few visible beads of sweat, carefully skims foam off a steaming large metal stockpot of broth with a long-handled fine mesh skimmer. One hand on the skimmer, one on the side of the pot with a towel. Let his eyes, the skimmer and the boiling surface of the soup be close together in the middle of the square. Several separate trays of meticulously prepared ingredients in foreground: sliced scallions, peeled carrots, mushrooms and neatly trimmed vegetables. A round analog wall clock with hands and simple marks only, NO numerals, and the last dusk light through a side window hint at how much time has passed. The emotional center is his concentrated work, not a finished dish. Contemporary hand-painted Japanese anime, fine cel outlines, lively warm amber interior light with cool indigo window light. No additional people or text.
```
