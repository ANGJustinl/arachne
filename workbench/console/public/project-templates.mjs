// Project entry points are workflows. Mesh primitives live in Add > Mesh.
export const projectTemplates=Object.freeze({
  general:{label:'常规',icon:'fileNew',area:'modeling',shape:'cube',hint:'立方体、摄像机和一盏主光'},
  modeling:{label:'建模',icon:'meshObject',area:'modeling',hint:'空场景 · 按 Shift + A 添加物体'},
  material:{label:'材质制作',icon:'material',area:'material',shape:'sphere',hint:'材质预览球和着色器节点'},
  texture:{label:'纹理绘制',icon:'brush',area:'material',shape:'sphere',hint:'预览球和空白绘制层 · 自有模型请用「导入模型」'},
  drawing:{label:'二维绘制',icon:'image',area:'drawing',hint:'透明画布和一个空白像素图层'},
  product:{label:'产品渲染',icon:'renderCamera',area:'modeling',shape:'sphere',hint:'摄影棚地面、三点布光和摄像机 · 未导入模型时使用预览球'}
});
