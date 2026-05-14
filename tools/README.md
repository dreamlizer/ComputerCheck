# 传感器桥接增强

这个目录用于放置可选的硬件监控桥接程序。它不是项目运行的硬性依赖；没有这些文件时，工具仍会继续使用 Windows 标准接口、WMIC 兜底和 `nvidia-smi` 路径采集数据。

## 推荐放置方式

可把以下任一程序放到对应目录：

- `tools/LibreHardwareMonitor/LibreHardwareMonitor.exe`
- `tools/OpenHardwareMonitor/OpenHardwareMonitor.exe`

程序启动采样时会自动尝试发现并拉起这些桥接程序，然后继续读取它们发布到 WMI 的温度传感器。

## 采集优先级

- CPU 温度：优先读取 `LibreHardwareMonitor` / `OpenHardwareMonitor` 暴露的 CPU Package 或 CPU Core 温度。
- GPU 温度：优先读取桥接程序暴露的 GPU 温度；如无桥接数据，再尝试 `nvidia-smi`。
- 系统温区：当 CPU / GPU 温度不可读时，会尝试读取 Windows ACPI 温区。
- 风扇：优先尝试 `nvidia-smi` 的 GPU 风扇，再尝试标准 `Win32_Fan`。

## 注意事项

- 很多 Windows 笔记本默认不暴露 CPU 温度，这不是程序故障。
- 即使桥接程序已运行，个别机器也可能仍然读不到风扇或温度，最终取决于机器是否把传感器暴露出来。
- 如果界面里显示“不可读”，可以打开 `/api/runtime/debug` 查看本次已经尝试过哪些采集路径。
