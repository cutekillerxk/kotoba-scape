# 日语合成语音

六个场景共 96 个词条。每个词条对应两段本地合成的 MP3，分别为 `src/audio/{id}.mp3`（词头）和 `src/audio/{id}-ex.mp3`（例句）。浏览器播放这些静态文件时无需语音服务账号或 API 密钥。

另有 6 段情境听力，文件位于 `src/transfer`，对应 `src/listen.json`。六段使用相同的合成音源和许可，已逐段抽听，时长约 33 秒。连同词卡共 198 段，约 354 秒。合成任务的额外 API 开销为零，人工复核时长未计量。

## 署名与再使用

> HTS Voice “Mei” (Normal), released by MMDAgent Project Team.  
> Copyright © 2009–2013 Nagoya Institute of Technology, Department of Computer Science.  
> [原声库许可声明](https://raw.githubusercontent.com/tsukumijima/pyopenjtalk-plus/master/pyopenjtalk/htsvoice/LICENSE_mei_normal.htsvoice) · [CC BY 3.0 Unported](https://creativecommons.org/licenses/by/3.0/)

KotobaScape 贡献者使用 [Open JTalk](https://open-jtalk.sourceforge.net/) 和 [pyopenjtalk-plus](https://github.com/tsukumijima/pyopenjtalk-plus) 将项目词头与例句合成为语音，调整语速、停顿和峰值，转码为单声道 24 kHz、64 kbps 的 MP3。此处仅提供合成结果，未捆绑声库、词典或合成程序。原作者和机构未参与本项目的审校或背书。

本项目按 [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/deed.zh-hans) 提供上述合成音频。允许分享、改编和商业使用。再发布时请保留声库及项目署名、原始来源、许可链接，标注后续改动，并遵守[完整条款](https://creativecommons.org/licenses/by/3.0/legalcode)。词条文本单独遵循仓库的内容许可。每个 MP3 的元数据含声库署名与链接，二次转码可能丢失这些信息。

## 本地生成

在项目根目录使用隔离的 Python 环境，另外安装含 `libmp3lame` 的 FFmpeg。生成现有音频时使用 Python 3.10.18、NumPy 2.2.6、FFmpeg 8.0.1。首次安装 Python 依赖需要联网，合成时无需联网。

```sh
python -m pip install pyopenjtalk-plus==0.4.1.post11 numpy==2.2.6
python scripts/generate.py src/words.json preview/audio --audit preview/audit.json
python scripts/generate_transfer.py src/listen.json preview/transfer --audit preview/transfer-audit.json
```

先检查 `preview` 下的试制结果，再替换公开音频。同名文件会被覆盖，删除过的词条需另行排查残留。审计文件包含每段的实际合成文本、发音、编码前时长和 MP3 的 SHA-256。不同版本的工具可能产生不同文件。

## 读音与质量复核

先对照词头假名及例句振假名校验分词结果，再合成，以保留词典中的词性、韵律和助词发音。发现歧义时只调整对应句子的合成输入。首批把「あと五分」中的「五分」读作「ごふん」，把店铺营业场景的「開きます」读作「あきます」。对「千発」单独检查实际发音「せんぱつ」。

首批 192 段用一次离线批处理生成，未调用付费 API。编码前合计约 321 秒。所有文件均通过解码和哈希检查。抽听了「電車」「本」及五条例句。合成音色有机械感，读音比对无法证明重音、连读、语调和停顿正确，尚待日语母语者复核。反馈问题时请附词条 ID、词头或例句、听到的读法与建议读法。
