# 魅族小窗 · 爸爸版

jinsb 源，添加地址（新版优先用带版本号地址，短地址有缓存）：

```
https://cdn.jsdelivr.net/gh/900pace-png/lumahub-source@main/meizu-window/repo.json
```

竖排默认：QQ、微信、抖音、X、Turrit、网易云音乐（`com.tencent.mqq,com.tencent.xin,com.ss.iphone.ugc.Aweme,com.atebits.Tweetie2,com.seastar.turrit,com.netease.cloudmusic`），可在插件设置里改。

手势（爸爸版保留）：桌面边角向内滑呼出竖排液态玻璃条；侧边细栏杆桌面和 App 内都长住侧边、横滑打开（只开菜单不误开软件，点图标才开），长按栏杆拖拽靠边吸附；「更多」液态玻璃面板带搜索、左右滑翻页；普通窗左下角小圆 ⤢ 拖拽缩放（往左下拉变大、往右上拉缩小，右上角固定，松手记住尺寸），点左下角出菜单（迷你/全屏/关闭）；迷你窗拖动贴边隐藏、单击还原、双击全屏。

1.0.22 去掉左上角旋转按钮和底部长条手柄，改左下角拖拽缩放；安卓式重排时拖出的新尺寸写进场景 frame，应用按新尺寸重新排版。

1.0.21 安卓式小窗尺寸：竖屏应用默认约屏宽 72%×屏高 55% 靠右上，场景 frame 改成小窗逻辑尺寸、应用按小窗重新排版（字号正常，不再整屏等比缩小细长小字）；横屏游戏仍全屏缓冲自动横窗铺满；关闭/全屏/点图标全屏恢复整屏尺寸；设置「安卓式小窗尺寸」可关回旧整屏缩小。

1.0.20 修打开设置/微信时小窗变大变小、画面缩放跳和闪：方向/场景尺寸连续两拍稳定才采信，图层只处理自己场景且先建新 host 再摘旧的，几何没变不重复写 frame，保活钩子不再误拦前台场景。

小窗逻辑（1.0.19 起换 MilkyWay 的）：图层托管 `_UISceneLayerHostContainerView` 逐层 `_createHostViewForLayer:`（键盘外部层单独全屏放），代替 presenter 的 presentationView；窗口方向跟随应用内容方向（`settings.interfaceOrientation` + `supportedInterfaceOrientations`），横屏游戏自动横窗铺满；保活强制前台并拦截停用/托管前台关闭。图层托管建不出来时回退 presenter。

建议关掉 jinsb 内置 MilkyWay 后重新注入，一次只开一个小窗插件。未真机验证。

手势/UI 基于 WuBarlynn《魅族小窗全手势》2.6.2，MIT License，见 LICENSE。小窗逻辑借鉴 34306 MilkyWay / MilkyWayReborn（原作 akusio MilkyWay2），为自己的 JS 实现、未复制其原生代码；该仓库未标许可证，作者声明保留在 LICENSE 与源码头。
