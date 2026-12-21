# 日语合成语音

六个场景共 96 个词条。每个词条对应两段本地合成的 MP3，分别为 `src/audio/{id}.mp3`（词头）和 `src/audio/{id}-ex.mp3`（例句）。浏览器播放这些静态文件时无需语音服务账号或 API 密钥。

另有 6 段情境听力，文件位于 `src/transfer`，对应 `src/listen.json`。六段已逐段抽听，时长约 33 秒。18 组辨析共 36 个词项，其中 10 个复用词头语音，另 26 段位于 `src/pairs`，对应 `src/contrasts.json`。正式词库共 224 个 MP3，编码前约 376 秒，使用相同的合成音源和许可。合成任务的额外 API 开销为零，人工复核时长未计量。

**新例句默认采用 B 版**，即合成语速 1.00、原音高。已发布的 96 条例句保留 0.92。词头和辨析词默认 0.88，情境听力默认 0.92。合成参数与播放器的播放倍速彼此独立。

## 署名与再使用

> HTS Voice “Mei” (Normal), released by MMDAgent Project Team.  
> Copyright © 2009–2013 Nagoya Institute of Technology, Department of Computer Science.  
> [原声库许可声明](https://raw.githubusercontent.com/tsukumijima/pyopenjtalk-plus/master/pyopenjtalk/htsvoice/LICENSE_mei_normal.htsvoice) · [CC BY 3.0 Unported](https://creativecommons.org/licenses/by/3.0/)

KotobaScape 贡献者使用 [Open JTalk](https://open-jtalk.sourceforge.net/) 和 [pyopenjtalk-plus](https://github.com/tsukumijima/pyopenjtalk-plus) 将项目词头与例句合成为语音，调整语速、停顿和峰值，转码为单声道 24 kHz、64 kbps 的 MP3。此处仅提供合成结果，未捆绑声库、词典或合成程序。原作者和机构未参与本项目的审校或背书。

本项目按 [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/deed.zh-hans) 提供上述合成音频。允许分享、改编和商业使用。再发布时请保留声库及项目署名、原始来源、许可链接，标注后续改动，并遵守[完整条款](https://creativecommons.org/licenses/by/3.0/legalcode)。词条文本单独遵循仓库的内容许可。每个 MP3 的元数据含声库署名与链接，二次转码可能丢失这些信息。

## 音拍和音调参考

「電車」分为「で・ん・しゃ」三拍，「切手」分为「き・っ・て」三拍。小写「ゃ」「ゅ」「ょ」和前一个假名合成一拍。「ん」「っ」「ー」各占一拍。长音也可能写成元音假名，例如「おじいさん」里的「い」。参见东京外国语大学的[拍](https://www.coelang.tufs.ac.jp/mt/ja/pmod/practical/01-10-01.php)、[长音](https://www.coelang.tufs.ac.jp/mt/ja/pmod/practical/02-02-01.php)和[促音](https://www.coelang.tufs.ac.jp/mt/ja/pmod/practical/02-01-01.php)教材。

学习端按[东京式音调](https://www.coelang.tufs.ac.jp/mt/ja/pmod/practical/01-08-01.php)给出简化的相对高低。0 表示没有下降核，正整数表示在第几拍后下降。平板型与尾高型单读时往往很难区分，可留意后接助词时的音高。示意格不表示实际时长或频率，不能据此判断整句语调。

[参考表](../src/accent-reference.json)由 [pyopenjtalk-plus](https://github.com/tsukumijima/pyopenjtalk-plus) 0.4.1.post11 分析项目词头生成。复用词卡录音的辨析词沿用原 ID。只采纳单一、可识别且词形、读音、合成假名、拍数都匹配的分析。122 个独立词头有 117 个机器建议。「見合わせる」「お代わり」「天気予報」「調味料」被拆为多段，「開く」指定读「あく」。这 5 项用 `null` 保留不确定性，均未填入默认音调。例句和情境听力仅做分拍。

安装下文的合成依赖后，第一条命令复核机器参考，第二条在词条或读音变动后重建参考表。重建后检查 Git 差异。学习端只读取仓库中的参考表，本地听审记录不会自动发布。

```sh
python -B scripts/accent_reference.py
python -B scripts/accent_reference.py --write
```

[发音质检](STUDIO.md#发音质检)在浏览器本地解码录音。绿色波形表示相对振幅。橙线用 40 毫秒分析窗、10 毫秒步长和自相关估算原始音频中的基频，在 80～500 Hz 内寻找连续的有声片段。短暂跳变、静音和弱相关段留空。清辅音、气声、背景噪声或泛音都可能影响结果。曲线没有与拍格逐一对齐，也不参与自动评分。

### 五组对照试听

运行 `npm run studio` 后，打开[对照试听](http://127.0.0.1:4186/lab)。用原速或 0.75 倍依次听「おじさん／おじいさん」「おばさん／おばあさん」「ビル／ビール」「来て／切手」「坂／作家」。也可以进入随机听辨，先听声音再作答。分数只保留在当前页面。

「おじさん」「おじいさん」「切手」来自正式辨析录音，另 7 段位于 [studio/samples](../studio/samples)，仅供对照。使用同一声库、0.88 倍合成语速和原音高，署名及许可同上。安装本地语音依赖后，运行 `npm run media:listening` 可在 `preview/pronunciation/` 生成包含全部声音的 `KotobaScape-listening.html` 和连播文件 `comparison.mp3`。试制与断点续作均不会覆盖正式素材。

## 检查和断点续作

先从项目根目录核对已有成品。以下命令仅用 Python 标准库，不会写入文件或调用合成程序。

```sh
python scripts/generate.py src/words.json src/audio --audit docs/audio-audit.json --resume --dry-run
python scripts/generate_transfer.py src/listen.json src/transfer --audit docs/transfer-audit.json --resume --dry-run
python scripts/generate_pairs.py src/contrasts.json src/pairs --audit docs/pair-audit.json --resume --dry-run
python -B -m unittest discover -s tests -p 'test_*.py'
```

当前 192 条词卡语音、6 条听力和 26 条独立辨析语音应分别显示 `render 0`。若数字大于零，检查上方逐条列出的原因。文件缺失、哈希异常、文本或读音变化、时长与编码格式不符都会安排重做。旧版审计缺少原文和读音字段时，脚本会根据合成文本与标注发音作兼容检查。

| 选项 | 示例与作用 |
| --- | --- |
| `--only` | `--only train-01` 只选词头，`--only train-01-ex` 只选例句。可重复传入，一次指定多条。情境听力使用 `--only train`。不传时选中整份输入 |
| `--resume` | 跳过文件和审计均通过检查的条目。缺省时对所有选中条目重新合成 |
| `--speed` | 指定合成语速，范围 0.75～1.15。显式设置优先。省略时，例句沿用该条审计记录的语速，无记录使用 1.00，旧记录无 `speed` 字段按 0.92。正式目录内其他录音也沿用已审语速。试制目录内词头、辨析词和情境听力使用各自默认值 |
| `--semitones` | 给整段合成语音升降音高，范围 −4～4 个半音，可用小数。负值降低、正值升高。省略时正式目录沿用该条的已审设置，新录音和试制目录默认 0。显式传 `0` 可恢复原音高 |
| `--dry-run` | 只列出计划。与 `--resume` 合用可查看还需补做哪些条目 |
| `--audit` | 指定与输出目录对应的 JSON 审计文件。试制时默认写入输出目录下的 `audit.json`，正式目录自动对应 `docs` 中的审计文件 |

正式目录 `src/audio`、`src/transfer`、`src/pairs` 分别绑定 `docs/audio-audit.json`、`docs/transfer-audit.json`、`docs/pair-audit.json`。生成器与正式目录不匹配、混用试制和正式审计、正式审计文件缺失、已有正式 MP3 缺少对应记录时，命令会在写入前停止。先恢复匹配的审计记录，再运行预检。

## 本地生成

在项目根目录使用隔离的 Python 环境，另外安装含 `libmp3lame` 的 FFmpeg。生成现有音频时使用 Python 3.10.18、NumPy 2.2.6、FFmpeg 8.0.1。首次安装 Python 依赖需要联网，合成时无需联网。

```sh
python -m pip install pyopenjtalk-plus==0.4.1.post11 numpy==2.2.6
python scripts/generate.py src/words.json preview/audio --audit preview/audio-audit.json --resume
python scripts/generate_transfer.py src/listen.json preview/transfer --audit preview/transfer-audit.json --resume
python scripts/generate_pairs.py src/contrasts.json preview/pairs --audit preview/pair-audit.json --resume
```

如果只想重做「五分」所在例句，可单独运行下面的命令。它会覆盖这条试制音频并更新对应审计项，其他条目保持原样。

```sh
python scripts/generate.py src/words.json preview/audio --audit preview/audio-audit.json --only train-07-ex
```

给以上命令加上 `--speed 0.80 --resume` 可制作一条较慢的例句。新记录会保存实际合成语速和音高调整量。此后省略 `--speed` 时，该例句仍沿用 0.80。若要改用 B 版，显式传入 `--speed 1 --semitones 0`。语速历史只取自当次使用的审计文件，空白试制目录从新例句默认值开始。`--resume` 只重做选中且参数、文件或内容发生变化的条目。

### 同句试听

安装上述依赖后，运行 `npm run media:audition`，打开 `preview/voicepilot/KotobaScape-voices.html`。单文件包含两句各三个版本，可逐条点播或按 A、B、C 的顺序连续播放。A 读取已发布录音，B 和 C 生成在独立预览目录。若需手工试制，下面是等效参数。

「この店は朝八時に開きます。」和「電車はあと五分で出発します。」可用于对照语速与音高。保留已发布的原版 A，在不同试制目录分别合成 B、C。

```sh
python scripts/generate.py src/words.json preview/voice-b --only cafe-03-ex --only train-07-ex --speed 1 --semitones 0 --resume
python scripts/generate.py src/words.json preview/voice-c --only cafe-03-ex --only train-07-ex --speed 1 --semitones -3 --resume
```

| 版本 | 语速 | 整体音高 | 对照目的 |
| --- | ---: | ---: | --- |
| A | 0.92 | 原音高 | 现有例句基准 |
| B | 1.00 | 原音高 | 新例句默认值，与 A 比较语速 |
| C | 1.00 | 降 3 个半音 | 与 B 比较音高 |

三版均使用 HTS Voice Mei（Normal）。试听时播放器保持 1 倍速。整体升降音高不会改变声库，也无法单独纠正日语词汇的高低音型。确认文本、读音和自然度后再考虑使用。

每次生成先将 MP3 和审计写到临时文件，校验后逐条替换。同一份审计文件一次只运行一个写入任务。遇错停止，修复原因后对原命令加 `--resume` 重跑。若进程在替换音频与替换审计之间被强制结束，下一次检查会发现缺失或哈希不符的项目。若要强制重做已有合格条目，保留 `--only` 并省略 `--resume`。

先检查 `preview` 下的试制结果，试听后将通过的 MP3 和对应审计项一起更新到正式目录。不要将部分试制记录整份覆盖正式审计。审计记录包含合成文本、发音、编码前时长和 MP3 的 SHA-256，新生成的记录还保存原文与预期读音。删除过的词条需另行排查残留。不同版本的工具可能产生不同文件。

## 读音与质量复核

先对照词头假名及例句振假名校验分词结果，再合成，以保留词典中的词性、韵律和助词发音。发现歧义时只调整对应句子的合成输入。首批把「あと五分」中的「五分」读作「ごふん」，把店铺营业场景的「開きます」读作「あきます」。对「千発」单独检查实际发音「せんぱつ」。

首批 192 段用一次离线批处理生成，未调用付费 API。编码前合计约 321 秒。所有文件均通过解码和哈希检查。抽听了「電車」「本」及五条例句。合成音色有机械感，读音比对无法证明重音、连读、语调和停顿正确，尚待日语母语者复核。反馈问题时请附词条 ID、词头或例句、听到的读法与建议读法。
