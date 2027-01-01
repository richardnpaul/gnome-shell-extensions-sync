import { SyncEngine } from '../../src/app/syncEngine.js';

const setup = () => {
  const events: string[] = [];
  const remote = {
    name: 'Remote',
    upload: vi.fn(async () => {
      events.push('upload');
    }),
    download: vi.fn(async () => {
      events.push('download');
      return { tweaks: {} };
    }),
  };
  const data = {
    collect: vi.fn(async () => {
      events.push('collect');
      return { keybindings: {} };
    }),
    apply: vi.fn(async () => {
      events.push('apply');
    }),
  };
  const ready = vi.fn(async () => {
    events.push('ready');
  });
  const createRemote = vi.fn(() => remote);
  return { events, remote, data, ready, createRemote, engine: new SyncEngine({ ready, createRemote, data }) };
};

describe('SyncEngine', () => {
  it('saves: waits for readiness, collects, then uploads', async () => {
    const { engine, events, remote } = setup();
    await engine.save();
    expect(events).toEqual(['ready', 'collect', 'upload']);
    expect(remote.upload).toHaveBeenCalledWith({ keybindings: {} });
    expect(console.debug).toHaveBeenCalledWith('[extensions-sync] [engine] saved settings to Remote');
  });

  it('reads: waits for readiness, downloads, then applies', async () => {
    const { engine, events, data } = setup();
    await engine.read();
    expect(events).toEqual(['ready', 'download', 'apply']);
    expect(data.apply).toHaveBeenCalledWith({ tweaks: {} });
    expect(console.debug).toHaveBeenCalledWith('[extensions-sync] [engine] applied settings from Remote');
  });

  it('creates the remote provider per operation so provider changes apply', async () => {
    const { engine, createRemote } = setup();
    await engine.save();
    await engine.read();
    expect(createRemote).toHaveBeenCalledTimes(2);
  });

  it('does not apply anything when the download fails', async () => {
    const { engine, remote, data } = setup();
    remote.download.mockRejectedValue(new Error('offline'));
    await expect(engine.read()).rejects.toThrow('offline');
    expect(data.apply).not.toHaveBeenCalled();
  });
});
