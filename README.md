# 言景町 · KotobaScape

**在风景中遇见日语。** 面向中文使用者的开源日语学习应用。选一本词包，在海边车站学「乗り換える」，再换一条没见过的路线，试试能否读出换乘站和下一程坐什么车。

[功能路线图](ROADMAP.md) · [词卡数据](src/words.json) · [制作与审校说明](docs/DATA.md) · [参与贡献](CONTRIBUTING.md) · [许可](CONTENT_LICENSE.md)

![言景町词包首页，展示两本词包和三个动词](docs/packs.jpg)

## 先试三个词

1. 打开《N4 常用动词》，点「开始学习」。按顺序学习「乗り換える、返す、集まる」。点喇叭听词头和例句，点[词卡](docs/pack-card.jpg)上的「展开场景」看活用、助词和易混词。临时查看「借りる」或「貸す」后，可以直接回到「返す」。
2. 先做「随词练习」，再试「情境检验」。检验会收起原图、注音和译文。看过解析或退出后重做都不会新增首次无提示成绩。每个词从第一次交卷或查看解析起满 24 小时，目录开放一道不同的阅读题。
3. 试试「专项练习」里的认义、读音和听辨。换到《交通与出行》时，「乗り換える」沿用同一套排期，两本词包各自保留书签。切回「词卡学习」仍能浏览[原有 96 张词卡](docs/preview.jpg)。

这是[示范词包](docs/PILOT.md)的第一阶段预览。新题待独立日语审校，实际学习效果尚未验证。参阅[知识库设计](docs/KNOWLEDGE.md)、[教学内容体系](docs/TEACHING.md)和[验收记录](docs/VALIDATION.md)。

## 现在能做什么

- **场景词卡**　海边车站、街角咖啡馆、雨中小巷、午后图书馆、暖帘拉面店、夏夜花火。16 组共 96 词，每词有假名、中文义项、例句、搭配和用法提示。支持搜索、等级筛选、收藏和开关振假名。
- **一词一画**　前四组和「手間」共 25 个词有独立的[日系动画风插画](docs/art-direction.md)。例如[第 4 组](src/art/group-04.png)用迈入电车的动作表现「乗る」，用图书馆交接图书的场景引出「借りる」。其余 71 个词按场景共用背景。
- **易混词辨析**　从「练习」或相关词卡的「搭配与用法」进入 [18 组辨析](docs/contrast.jpg)。先读新句子，再对照「借りる／貸す」等词的读音、释义与例句。支持分类、错题重练和首次成绩统计。
- **日语发音**　在「搭配与用法」和辨析答案里，看「電車」如何拆成「で・ん・しゃ」，听「おじさん／おじいさん」里多出的一拍。122 个独立词头中，117 个有[机器音调参考](docs/AUDIO.md#音拍和音调参考)，其余 5 个只显示分拍。音调尚待人工核验。
- **分项复习**　分别测试看词认义、假名拼写、听音辨义。每个词的各项能力独立安排复习。可选本组、全部、收藏或到期词，跳过不计错，错题回顾不重复计分。
- **换场景理解**　在「练习」页下方选择情境阅读或无字幕听力。共 12 道新题，作答后显示译文和判断依据，首次成绩与重练分开记录。
- **本地运行**　224 段合成音频随项目提供。无须注册或 API 密钥。浏览、收藏及作答进度只存于浏览器，支持导出和校验恢复。

N5～N2 是难度参考。当前提供小规模体验样本，暂不提供完整等级课程或考试分数预测。日语文本和合成音频仍需母语者审校。

## 素材工作台

维护者可在项目根目录运行 `npm run studio`，Windows 也可以直接双击 [studio.cmd](studio.cmd)。打开[本地工作台](http://127.0.0.1:4186)，可筛选词图与语音，批量排队、试听候选、逐项审校并导出记录。工作台与学习网页独立运行。

打开[插画质检](http://127.0.0.1:4186/quality)可以先隐藏词义，记录看图时的第一印象。揭晓后对照例句，检查动作方向、道具和手机裁切。支持调整焦点、退回返工和导出各版本的判断记录。

打开[发音质检](http://127.0.0.1:4186/pronunciation)，筛选长音、促音和指定读音，比较词头与例句、候选与正式录音。可看波形、慢放、循环、标注音调和记录返工原因。[五组对照试听](http://127.0.0.1:4186/lab)支持先听后选，无需安装合成工具。

[听审示例](docs/pronunciation.jpg) · [图意盲测示例](docs/quality.jpg) · [操作手册](docs/STUDIO.md) · [工作台截图](docs/studio.jpg) · [语音依赖与署名](docs/AUDIO.md)

语音由本地 Open JTalk 合成。词图支持导出绘图清单和批量导入 PNG，绘制在工作台外完成。候选通过后才替换本地正式文件。队列、临时文件、费用和审校记录保存在 Git 忽略的 `preview/studio/`。

## 本地开发

建议使用 Node.js 24 和 npm。以下命令从一个新的工作目录开始。

```sh
git clone https://github.com/cutekillerxk/kotoba-scape.git
cd kotoba-scape
npm ci
npm run dev
```

打开终端给出的本地地址。桌面端可用左右方向键切换同组词卡。点击组名切换其他词组。在右上角设置中调整语速和管理备份。

| 命令 | 产物或作用 |
| --- | --- |
| `npm run studio` | 启动素材工作台，仅限本机 |
| `npm run media:check` | 核对正式素材与词条、审计记录、许可标记及文件完整性 |
| `npm run media:decision -- check` | 核对[已公开的插画制作决定](docs/STUDIO.md#公开制作决定)与当前文件 |
| `npm run media:report` | 导出 JSON、CSV 台账及独立质检记录至 preview/studio |
| `npm run media:resume` | 续做已排队和失败的本地语音，保留候选供试听 |
| `npm run media:listening` | 生成可拷走的离线听辨页和五组连播 MP3，需[本地语音依赖](docs/AUDIO.md#本地生成) |
| `npm run media:audition` | 用两句日语比较三种合成参数，生成[离线试听页](docs/AUDIO.md#同句试听) |
| `npm test` | 测试词条、插画、音频、训练、排期和备份 |
| `npm run build` | 类型检查和静态网站构建，发布目录为 dist |
| `npm run preview` | 在本机预览构建结果 |
| `npm run portable` | 生成可直接打开的单文件 dist/KotobaScape.html，内含图、音频和许可说明 |

单文件可离线使用。浏览器对本地文件的存储规则各异，换设备、换网址或替换文件前请导出备份。网站版与单文件版不共享进度。自己部署时请保留署名和许可文件。

## 导出基础词库

执行 `npm run export`，在 dist 下取得版本化词包，包含 96 条基础词卡的 JSON、UTF-8 CSV、可导入 Anki 的制表符文本、署名与 SHA-256 清单。不包含音频、示范包题目和个人学习记录。详见[样本验收](docs/VALIDATION.md)。

## 项目结构

| 路径 | 内容 |
| --- | --- |
| src/catalog.json、src/packs.json | 共用场景和分组目录、词包顺序与教学内容 |
| src/packProgress.ts、src/packTasks.ts | 词包书签、检验和延迟复测 |
| src/words.json、src/contrasts.json、src/read.json、src/listen.json | 词库、易混词辨析与情境题目 |
| src/memory.ts、src/quiz.ts、src/answers.ts | 独立排期、出题与日语输入处理 |
| src/audio、src/pairs、src/transfer | 词头、例句、辨析与情境听力音频 |
| src/art、public/scenes.png | [词图索引](src/art/catalog.json)、独立词图和共用场景 |
| docs | [插画提示词](docs/art-direction.md)、[音频制作](docs/AUDIO.md)、校验清单和规范 |
| studio、scripts/media | 本地素材工作台、文件检查、任务队列与审校记录 |
| scripts | 本地语音生成、许可打包和离线构建 |
| tests | Node.js 和 Python 回归测试 |

插画语境和间隔复习的产品灵感来自[词光 Word Atlas](https://github.com/designfuchen/word-atlas)。本项目独立实现了界面、日语数据结构和训练流程，使用 [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs) 进行排期。代码采用 MIT，项目文字与插画采用 CC BY 4.0，日语合成语音的来源和独立许可见[内容说明](CONTENT_LICENSE.md)。
