# 《幸福里 404 (1999)》Google Colab 重资产云端卸载管线指南

本管线将 **AI 3D 英雄道具生成（Hunyuan3D-2）**、**4K PBR 纹理超分（Real-ESRGAN）** 以及 **Blender 4.5 CUDA/OptiX 高模烘焙与 Cycles Look-Dev 渲染** 全部卸载到 Google Colab 云端 GPU；本地 RTX 4060 笔记本保持低温低负载，仅运行 UE 5.9 增量导入（`-Mode incremental` 默认 `-NullRHI`，零 GPU 抓图）。

---

## 1. 账号分工策略（1 Ultra + 3 Pro 并行）

| 账号角色 | 建议运行时 GPU | 推荐运行的 Notebook | 核心职责与单次批量建议 |
| :--- | :--- | :--- | :--- |
| **Colab Ultra（主力）** | H100 80GB / A100 80GB | `01_colab_ai_3d_hero_props.ipynb`<br>`02_colab_4k_pbr_and_blender_gpu_bake.ipynb`（Track B） | 1. 完整版 `Hunyuan3D-2` 高精英雄资产（林素秋面具、红绣花鞋高清版、木质香案神龛）<br>2. Blender 4.5 OptiX 4K 高模烘低模（Normal/AO/Curvature）与 128-spp Cycles Look-Dev 审片 |
| **Colab Pro #1** | L4 24GB / T4 16GB | `01_colab_ai_3d_hero_props.ipynb` | 批量生成中式生活道具组 A：老式拨盘电话、铸铁蜂窝煤炉、复古暖水瓶与搪瓷缸（T4 自动降级 `Hunyuan3D-2mini`） |
| **Colab Pro #2** | L4 24GB / T4 16GB | `01_colab_ai_3d_hero_props.ipynb` | 批量生成中式生活道具组 B：90 年代生锈台式风扇、暗红漆木牌匾，或基于自备参考图生成定制道具 |
| **Colab Pro #3** | L4 24GB / T4 16GB | `02_colab_4k_pbr_and_blender_gpu_bake.ipynb`（Track A） | Real-ESRGAN 4x GPU 纹理超分 + DirectX `-Y` 法线/粗糙度/AO 合成（筒子楼石灰墙、绿墙裙、水磨石、红棕木门、暗红布料 4K 贴图套组） |

---

## 2. Google Drive 共享目录约定

推荐在 **主账号（Ultra）** 的 Google Drive 根目录创建共享文件夹并分享“编辑者”权限给 3 个 Pro 账号：

```text
MyDrive/Xingfuli404_ColabDrops/
├── refs/                        # （可选）自备道具参考图，按 <prop_id>.png 命名，Notebook 01 自动优先使用
├── pbr_inputs/                  # （可选）待 4x 超分的 1999 材质底图 (*.png / *.jpg)，Notebook 02 Track A 读取
├── bake_inputs/                 # （可选）高/低模对 (<id>_high.glb + <id>_low.glb) 或单模型，Notebook 02 Track B 读取
├── 1999_hero_props_v1.zip       # Notebook 01 自动导出成品包
├── 1999_pbr_4k_pack_v1.zip      # Notebook 02 Track A 自动导出成品包
└── 1999_cycles_bake_v1.zip      # Notebook 02 Track B 自动导出成品包
```

> 3 个 Pro 账号可在 Google Drive 中将主号分享的 `Xingfuli404_ColabDrops` 右键 **“添加快捷方式到云端硬盘”**，使所有账号统一使用 `/content/drive/MyDrive/Xingfuli404_ColabDrops/` 路径零改动协作。

---

## 3. 本地三步导入 UE 5.9（零 GPU 发热）

在 Colab 运行完对应 Notebook 后，成品 `.zip` 会自动写入 `MyDrive/Xingfuli404_ColabDrops/` 并触发浏览器下载。回到本地 Windows PowerShell 执行：

```powershell
cd d:\scare_game\ue5-demo

# 方式 A：导入指定下载的 .zip 包（仅校验解压到 RawAssets\ColabDrops\<pack_name>\）
.\scripts\import_colab_bundle.ps1 -ZipPath "C:\Users\小外套\Downloads\1999_hero_props_v1.zip"

# 方式 B：校验解压并一键触发 UE 5.9 增量入库（-Mode incremental 默认 -NullRHI，不占 GPU）
.\scripts\import_colab_bundle.ps1 -ZipPath "C:\Users\小外套\Downloads\1999_hero_props_v1.zip" -Force -SyncUE5

# 方式 C：配合 Google Drive 桌面端，自动抓取同步目录中最新的 .zip 包并同步到 UE 5.9
.\scripts\import_colab_bundle.ps1 -DriveSyncDir "G:\My Drive\Xingfuli404_ColabDrops" -Force -SyncUE5
```

导入完成后，资产位于 UE 5.9 内容浏览器 `/Game/ColabDrops/<pack_name>/`，原有走廊基础资产走缓存 100% 跳过，几十秒内完成增量同步。

---

## 4. `colab_drop_manifest.json` 规范速查

完整 JSON Schema 见 [`colab_drop_manifest.schema.json`](./colab_drop_manifest.schema.json)。所有 Colab 输出包必须满足以下硬约束（`import_colab_bundle.ps1` 会自动拦截不合规包）：

- `schema_version`: 固定 `1`
- `scale_convention`: 固定 `"ue5_cm_minus_y_forward_z_up"`（Blender Metric `1.0m` + `FBX_SCALE_ALL` 导出至 UE5 `100cm`，朝向 `-Y` Forward / `+Z` Up，底部贴地 `min_z = 0.0`）
- `normal_convention`: 固定 `"directx_minus_y"`（所有法线贴图均为 DirectX `-Y` 绿通道；OpenGL 烘焙输出已由 Notebook 自动执行 `G = 255 - G` 翻转，UE5 导入保持 `flip_green_channel=False`）
- 每个资产包含非空 `Meshes/SM_*.fbx` 与完整 PBR PNG 贴图（`_D.png` sRGB、`_N_DX.png` DirectX Normal、`_R.png` Linear、`_M.png` Linear、`_AO.png` Linear）

---

## 5. 常见问题速排

1. **T4 16GB 显存不足（OOM）**：Notebook 01 会自动识别 T4 并切换至 `tencent/Hunyuan3D-2mini` + FP16 序列卸载，并在每个道具完成后清理显存；如仍紧张，可将 `RUN_TEXTURE_PAINT` 设为 `False` 或把单批道具拆分为每次 2~3 个。
2. **Colab 现代 PyTorch 报错 `No module named torchvision.transforms.functional_tensor`**：Notebook 02 Track A 已内置 `basicsr` 兼容补丁，自动映射到 `torchvision.transforms.functional`，无需手动降级 PyTorch。
3. **Colab VM 未暴露 OptiX 设备**：Notebook 02 Track B 的 Blender 4.5 脚本会自动按 `OPTIX -> CUDA -> CPU` 降级，并在日志中打印最终启用的 GPU 型号。
4. **重复更新同名资产包**：本地执行 `import_colab_bundle.ps1` 时加上 `-Force` 参数覆盖旧目录，随后 `build_pt_demo.py` 会按文件哈希增量重导有变更的文件。
