import System from 'system';

const run = vi.hoisted(() => vi.fn());
vi.mock('../../src/app/bootstrap.js', () => ({ run }));

describe('app/main', () => {
  it('runs the app with the program name and ARGV, then exits with its status', async () => {
    (globalThis as any).ARGV = ['--gapplication-service'];
    (System as any).exit = vi.fn();
    run.mockResolvedValue(3);
    await import('../../src/app/main.js');
    expect(run).toHaveBeenCalledWith(expect.stringMatching(/^file:.*\/src\/app\/main\.ts$/), [
      '/usr/bin/gjs',
      '--gapplication-service',
    ]);
    expect((System as any).exit).toHaveBeenCalledWith(3);
  });
});
