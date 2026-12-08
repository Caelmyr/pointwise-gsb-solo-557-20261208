# Ridge Fold · 顶棚铆接台

逐块选择顶棚对角铆法，显示实际三角坡面和相邻面板的坡度跳变；在另一测台按真实点位复读同一件。

## 启动

在项目根运行：

```sh
python3 -m http.server 8000
```

打开 `http://127.0.0.1:8000/`。普通入口为 `index.html`，只用原生 HTML、CSS、JavaScript 和浏览器 API，无需构建、安装前端包或访问业务后端。

## 普通操作

1. Rivet bench 选 Manual bench 并点 Mount setup。
2. 依次点 Rivet A 或 Rivet B 完成三块面板；表格记录每步铆法、费用和坡度。
3. Old corner PNG 与 Actual canopy PNG 分别导出旧角图和真实三角坡面图，Seams CSV 导出已发生的铆接读数。
4. Remaining work orders 输入费用与坡度跳变上限，Find continuations 比较从当前工件继续的安排。
5. Receiver 选当地站与点位后 Measure point，Points CSV 保留实际读到的数据。Save rivet archive / Open rivet archive 续开原件。

## 检查

```sh
node --test --test-reporter=tap test/core.test.mjs
```

测试命令对应此版本已经存在的测试文件；文档本身不代替实际执行结果。浏览器操作所得文件请在独立页面重新打开核对。

## 范围

这是三面板的静态铆接教学模型，不提供任意曲面建模或结构力学仿真。每个面板由所选对角确定两张三角面，点高按实际所在三角计算；旧角图不能表达对角改变带来的全部坡面差别。

本说明对应正常产品源码版本 `1d5df5be0eea4e9eeb93133735ed6f6236092c1f`。
