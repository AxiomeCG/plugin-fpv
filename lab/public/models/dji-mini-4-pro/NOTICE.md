# DJI Mini 4 Pro

The robot description in this folder is Pascal's own: DJI publishes no model of this
robot. It is drawn part by part by `tools/robot-catalog/authored/dji_mini_4_pro.py` from
the dimensions and ranges DJI publishes (https://www.dji.com/mini-4-pro/specs). It is not DJI's model, and its shapes are approximate.

DJI and Mini 4 Pro are trademarks of SZ DJI Technology Co., Ltd., which neither made nor endorses this model.

## How it reaches this folder

- `robot.urdf` is the description the script writes, with the paths of the meshes it draws
  pointing at the files in `meshes/`.
- The meshes were converted from Collada and STL to binary glTF and simplified from
  28,472 to 28,408 triangles, with normals recomputed (edges sharper
  than 40° stay sharp). Vertices stay in each link's frame as authored.

Converted by `tools/robot-catalog/convert.ts`.
