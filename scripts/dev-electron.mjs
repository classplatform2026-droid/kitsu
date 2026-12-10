import { spawn } from 'node:child_process';

const server = spawn('npx', ['tsx', 'server.ts'], {
  stdio: 'inherit',
  shell: true,
});

const waitAndLaunchElectron = async () => {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch('http://127.0.0.1:3000/api/health');
      if (res.ok) break;
    } catch {
      // waiting
    }
    await new Promise((r) => setTimeout(r, 300));
  }

  const electronProc = spawn('npx', ['electron', 'dist-electron/main.cjs'], {
    stdio: 'inherit',
    shell: true,
    env: {
      ...process.env,
      KITSU_EXTERNAL_SERVER: '1',
      KITSU_APP_URL: 'http://127.0.0.1:3000',
    },
  });

  electronProc.on('exit', () => {
    server.kill();
    process.exit(0);
  });
};

void waitAndLaunchElectron();
