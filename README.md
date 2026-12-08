# Ridge Fold · 顶棚铆接台

逐块选择顶棚对角铆法，显示实际三角坡面和相邻面板的坡度跳变；在另一测台按真实点位复读同一件。新增“雨流收集与重力送罐”工位：重放普通实档的真实六三角面，路由有限雨包，并自动构造、独立收件一条檐槽与重力管路到同一罐。

## 启动

在项目根运行：

```sh
python3 -m http.server 8000
```

打开 `http://127.0.0.1:8000/`。普通入口为 `index.html`，只用原生 HTML、CSS、JavaScript 和浏览器 API，无需构建、安装前端包或访问业务后端。雨流工位为 `rain.html`，独立接台为 `rain-accept.html`。

## 普通操作

1. Rivet bench 选 Manual bench 并点 Mount setup。
2. 依次点 Rivet A 或 Rivet B 完成三块面板；表格记录每步铆法、费用和坡度。
3. Old corner PNG 与 Actual canopy PNG 分别导出旧角图和真实三角坡面图，Seams CSV 导出已发生的铆接读数。
4. Remaining work orders 输入费用与坡度跳变上限，Find continuations 比较从当前工件继续的安排。
5. Receiver 选当地站与点位后 Measure point，Points CSV 保留实际读到的数据。Save rivet archive / Open rivet archive 续开原件。

## 雨流收集与重力送罐

1. 在普通入口按 Manual bench → Mount setup，依次真实铆 A/B/A，再 Save rivet archive（普通铆接、点探、PNG、缝表和原档全部保留）。
2. 打开 `rain.html`，Open rivet archive 读入该普通实档；坐标按米解释，棚不改形、不重选对角。
3. 载入或编辑雨/材料/罐单（`canopy-rain-job/1` JSON），点 Replay rain & qualify station。
4. 每格是一份等面积有限竖直雨包，沿真实三角面负高度梯度下行；谷边续行、脊不吸引，平水/未定义续流被明确拒绝且不造水。
5. 软件从当前真实离檐分布自动构造檐槽端（真实 drip x 各 ±0.005 m），采用一件满足全部物理条件的最短合格件，并给一件只读反向损益；改槽限、最低水量或管长会现场重构。
6. 槽与旧 (0,0) 角斗各以真实连续 12 边理想薄壁管重力送入同一当前罐；逐段坡降、全段棚外余隙、罐口区域全部核验后才把雨量计为到罐。
7. 可点/可输单元格查看真实路径，导出真实雨流 PNG、工位 PNG、槽/管 JSON、雨流记录和含构造/收件快照的完整工程。
8. 在 `rain-accept.html` 只读普通源、当前本地单和真实硬件文件，独立重算重核；倒坡、断口、伪管壁或罐移走一律拒收并保留上一合格实体。

## 检查

```sh
node --test --test-reporter=tap
```

旧快测仍可单独运行：

```sh
node --test --test-reporter=tap test/core.test.mjs
```

测试命令对应此版本已经存在的测试文件；文档本身不代替实际执行结果。浏览器操作所得文件请在独立页面重新打开核对。

## 范围

铆接台是三面板的静态铆接教学模型，不提供任意曲面建模或结构力学仿真。雨流工位只做本台有限雨包、三角/谷重力与理想槽管的明确几何资格：不承诺一般水文/CFD、连续面雨积分、粘性流体、喷溅蒸发、管压或结构强度，也不声称任意复杂槽形的全局最优。每个面板由所选对角确定两张三角面，点高按实际所在三角计算；旧角图不能表达对角改变带来的全部坡面差别。
