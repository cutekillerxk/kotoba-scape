# 数据与评审约定

## 词卡

源数据见 [words.json](../src/words.json)。首批固定六个场景，每个场景 16 条，两个数字表示组号。顺序由 src/content.ts 中的场景列表决定。每个稳定 ID 表示一个具体读音和义项。若更换义项，必须分配新 ID 并提供学习记录迁移策略。

| 字段 | 含义 |
| --- | --- |
| id、scene | 例如 train-01、train。音频按 ID 命名 |
| word、reading | 日文表记和假名读音。保留长音、促音和拗音 |
| level、pos、zh | 编辑估计的难度、词性和该场景的简明中文义项 |
| example、ruby、translation | 原句、标音文本与译文。标音采用 `[電車\|でんしゃ]に[乗\|の]る`，去掉读音后应能还原原句 |
| phrase、phraseZh、note | 常用搭配、译义、用法提示 |

## 情境题

[阅读](../src/read.json)与[听力](../src/listen.json)分别用独立的陌生材料。id 标记场景，focus 指向关联词卡，text、ruby、translation 表示原文、注音和译文。question 为题干，choices 的第一项为正确答案，界面随机打乱顺序，explanation 写出判断依据。首次提交的正误存入独立记录，跳过与再次作答不改动它。换题须同时更新记录标识。

## 易混词辨析

[contrasts.json](../src/contrasts.json) 收录 18 组辨析，每个场景 3 组。每组用两个例句说明区别，再用一个新情境检验能否选对词。

| 字段 | 约定 |
| --- | --- |
| `id`、`scene`、`related` | 稳定的辨析组 ID、所属场景和至少一个同场景词卡 ID。更换考点时分配新 ID 并迁移旧进度 |
| `category`、`title`、`tip` | 类别为中日异义、近音词、自他动词或相关词义。标题点出困惑，提示给出判断依据 |
| `items` | 两个词项各含表记 `word`、读音 `reading`、释义 `zh`、例句 `example`、译文 `translation` 和语音引用 `wordId` |
| `challenge.sentence`、`challenge.choices`、`challenge.correct` | 题干只留一个全角空位 `＿`。选项与两个词项同序，正确项下标为 0 或 1 |
| `challenge.translation`、`challenge.explanation` | 给出填好后的译文，解释正确项的依据和另一项不适用的原因 |

已有词卡的表记与读音都吻合时，把词卡 ID 写入 `wordId` 和 `related`，复用词头语音。其余项将 `wordId` 设为 `null`，按组 ID 和从 1 开始的词项序号生成[辨析语音](AUDIO.md)。例如 `open-door-1.mp3` 中「開く」读「あく」。

## 训练记录

训练键由认义、读音或听辨与词卡 ID 组合。每个键使用独立的 ts-fsrs 卡片，首次提交按 Good 或 Again 评分，错题回放不重复排期。浏览不启动复习。拼写仅统一宽度、片假名和平假名，长音、促音与小写假名必须正确。听辨题须先播放才可提交。

进度只存入当前浏览器。`kotobascape/v1` 备份含浏览、收藏、每日答题汇总、FSRS 记录、情境题首次结果和辨析记录，不包含设备偏好。导入前会校验版本、日期、词条、题目、FSRS 回合与计数，确认后才覆盖。本地文件和网站属于不同存储空间，切换时使用备份。

### 辨析进度

V1 的 `contrasts` 字段可选，旧备份缺少它时按无记录处理。每条记录以辨析组 ID 为键，只含 `first` 和 `last`。辨析不影响词卡复习排期。

- 首次直接答题时，两项同时记录正误。答对为 `true`，答错为 `false`。
- 首次作答前选择「直接看解析」，两项均记为 `null`。这组不再计入首次成绩。已有记录后再看解析不会改动记录。
- 重练只更新 `last`。最近一次答错就标为「待重练」，答对后移出。仅跳过不产生记录。
- 导入时只接受已知组 ID。`last` 为 `null` 时，`first` 也必须为 `null`。
