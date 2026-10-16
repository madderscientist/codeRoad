# 黑白棋 Reversi
- 创建时间：2022年1月18日，15:18:57
- 目的：手机上也要能玩黑白棋。
- 使用：https://madderscientist.github.io/codeRoad/Reversi/bwc.html

## 2026/10/16 更新：AI 对战
模型输入 `board` 为 float32 `[1,2,8,8]`，通道 0 为棋盘，通道 1 填当前行棋方。输出为 `policy_logits [1,64]` 和当前行棋方视角的 `value [1,1]`。MCTS 采用合法动作 mask、`c_puct=1.25`，按访问次数选点，并按实际颜色处理 pass 后的价值回传。

推理使用 noteDigger 的[推理库](https://madderscientist.github.io/noteDigger/dataProcess/AI/dist/bundle.min.js)，因此需要访问网络。