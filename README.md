# X1 健康诊断 MVP

推荐双击 `Start-ThinkPad-Health.bat` 启动。
如你更习惯中文入口，也可以继续使用 `双击启动-ThinkPad健康诊断.bat`。

## 功能
- 展示硬件基础信息：CPU、内存、硬盘、显卡、电池基础信息。
- 后台自动采样，默认检测时长为 30 分钟。
- 支持手动提前结束检测并生成报告。
- 报告默认输出到桌面 `ThinkPad健康诊断报告` 文件夹。
- 实时状态会展示 CPU、内存、磁盘忙碌度、电源模式、温控和高占用进程。
- 黑屏相关事件支持弹窗查看记录，并可一键复制。
- 可选 DeepSeek API Key，用于对检测结果生成更容易读懂的报告解读。

## 说明
- 运行环境：Windows + Node.js 18+。
- 启动后会自动打开浏览器；默认优先尝试 `http://127.0.0.1:17888`，若端口被占用会自动顺延到后面的备用端口。
- 采样间隔：4 秒。
- 基础信息采集优先使用 PowerShell，失败会自动降级到 WMIC 兜底。
- 运行时采集已拆成短链路，避免一条 PowerShell 采集链路过重导致整体失败。
- 若设备识别为台式机，会显示“无电池”而非电池健康度。
- 可执行 `打包发布.bat` 一键生成可分发桌面版，输出在 `dist` 目录。
- 可执行 `Create-Desktop-Shortcut.bat` 在桌面创建带图标快捷方式。
- 如你更习惯中文入口，也可执行 `创建桌面图标.bat`。

## 设置项
- `标题遮罩`：默认 75%。页面向上滚动后，标题区域会出现半透明遮罩，减少内容与标题重合；设置为 0% 等同于关闭遮罩。
- 拖动 `标题遮罩` 拉杆时会实时预览透明度。
- `DeepSeek API Key`：只在需要“报告解读”时使用；不填写也不影响本地检测与报告生成。

## 报告位置
- 默认报告目录：桌面 `ThinkPad健康诊断报告`。
- 桌面版会使用 Windows 真实桌面位置。
- 双击启动脚本也会优先读取 Windows 真实桌面位置，避免 OneDrive 桌面迁移后保存到错误目录。
- 如需改位置，可在启动前指定 `TP_REPORT_DIR`。
- 电池报告默认按修改时间保留 10 份，可用 `TP_BATTERY_REPORT_KEEP` 调整；设置为 `0` 表示不保留旧电池报告。

## 温控与风扇采集
- 当前已把“温度”和“风扇”拆成两项分别采集、分别记录来源与失败原因。
- 温度项会优先尝试硬件监控桥提供的温度传感器，再尝试 `MSAcpi_ThermalZoneTemperature` 的 ACPI 温区，最后再尝试 `nvidia-smi` 的 GPU 温度。
- 风扇项会优先尝试 `nvidia-smi` 的 GPU 风扇，再尝试标准 `Win32_Fan` 风扇接口。
- CPU 温度在 Windows 标准接口里经常不可读；如果机器没有把 CPU 传感器暴露出来，界面可能只能显示系统温区或 GPU 温度。
- 没有独显的笔记本依然可以正常运行，只是不会命中 `nvidia-smi` 的 GPU 温度或风扇路径。
- 对希望读取 CPU Package 温度的设备，更推荐接入 `LibreHardwareMonitor` 或 `OpenHardwareMonitor`。
- 报告 JSON 里的 `session.analysis.summary.thermal` 和 `session.analysis.summary.fan` 会分别记录本次检测是否读到温度/风扇数据、主要来源、来源命中次数，以及最后一次有效值。
- `/api/runtime/debug` 可以直接查看当前缓存采样里的温度、风扇、磁盘延迟、电源上下文以及各自的尝试路径，方便排查 ThinkPad / X1 上到底卡在哪一步。

## 电源模式
- 电源模式优先读取 Windows 当前电源方案。
- 如果 Windows 只返回电源方案 GUID，程序会把常见 GUID 映射为“高性能”“平衡”“节能”“卓越性能”等可读名称。
- 界面会尽量同时显示当前供电状态，例如插电、电池供电或充电中。

## 可选传感器桥
- 如果机器上已经运行 `LibreHardwareMonitor` 或 `OpenHardwareMonitor`，并把传感器发布到 WMI，本工具会优先读取它们暴露出来的温度数据。
- 如果项目目录下存在 `tools/LibreHardwareMonitor/LibreHardwareMonitor.exe` 或 `tools/OpenHardwareMonitor/OpenHardwareMonitor.exe`，程序也会在启动采样时自动尝试发现并拉起它们。
- 建议优先使用 `LibreHardwareMonitor`，因为它对 CPU Package、主板、GPU 等温度的覆盖通常更完整。
- 接入后常见来源值包括：
- `lhm-cpu-temp` / `ohm-cpu-temp`：优先级最高，表示读到了 CPU 温度。
- `lhm-gpu-temp` / `ohm-gpu-temp`：表示读到了 GPU 温度。
- `acpi-thermal-zone`：表示读到了 ACPI 暴露的温区。
- `nvidia-smi-temp`：表示来自 NVIDIA 驱动工具的 GPU 温度。
- `nvidia-smi-fan` / `win32-fan`：表示当前成功读到了风扇。
- 如果仍显示“不可读”，通常说明机器没有暴露标准 WMI / EC 传感器，或者没有启用硬件监控桥；这时可结合 `/api/runtime/debug` 看本次已经尝试过哪些路径。
