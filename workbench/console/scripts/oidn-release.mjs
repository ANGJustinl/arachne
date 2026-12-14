const releases={
  'darwin-arm64':['arm64.macos.tar.gz','98e0aca8e7ab69e9f4f0191582a500fd8b0d9085d68662f18ab6469e934a6efd'],
  'darwin-x64':['x86_64.macos.tar.gz','a4341639005a33ce0d944bd7c771ce34de1465be7eb3189b7c3b5b0064429832'],
  'linux-x64':['x86_64.linux.tar.gz','743c3e2aff8c220d5d70fe6cb970fb3d36f2702d2693c61d1d148e404cf37cd6'],
  'win32-x64':['x64.windows.zip','f11f91bc072a5e3a564515724cb72ab8fcfbc445c84a84c197ff9b16cc01396f']
};

export function oidnRelease(platform){
  const release=releases[platform];
  if(!release)throw Error('当前平台没有可用的 OIDN 安装包');
  const [suffix,digest]=release;
  return ['oidn-2.5.1.'+suffix,'https://github.com/RenderKit/oidn/releases/download/v2.5.1/',digest];
}
