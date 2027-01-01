import { DataRegistry } from '../../../src/app/data/index.js';
import { FakeSettings } from '../../mocks/gio.js';

const settings = (flags: number) => {
  const s = new FakeSettings();
  s.values = { 'data-providers': flags };
  return s as any;
};

const providers = () => ({
  extensions: { collect: vi.fn().mockResolvedValue({ 'a@b': {} }), apply: vi.fn().mockResolvedValue(undefined) },
  keybindings: { collect: vi.fn().mockReturnValue({ '/k/': 'K' }), apply: vi.fn() },
  tweaks: { collect: vi.fn().mockReturnValue({ '/t/': 'T' }), apply: vi.fn() },
});

describe('DataRegistry', () => {
  it('collects every enabled section', async () => {
    const p = providers();
    await expect(new DataRegistry(settings(0b111), p).collect()).resolves.toEqual({
      extensions: { 'a@b': {} },
      keybindings: { '/k/': 'K' },
      tweaks: { '/t/': 'T' },
    });
  });

  it.each([
    [0b001, ['extensions']],
    [0b010, ['keybindings']],
    [0b100, ['tweaks']],
    [0b000, []],
  ])('collects only enabled sections for flags %i', async (flags, sections) => {
    const result = await new DataRegistry(settings(flags), providers()).collect();
    expect(Object.keys(result)).toEqual(sections);
  });

  it('applies enabled sections present in the data, in order', async () => {
    const p = providers();
    const order: string[] = [];
    p.extensions.apply.mockImplementation(async () => order.push('extensions'));
    p.keybindings.apply.mockImplementation(() => order.push('keybindings'));
    p.tweaks.apply.mockImplementation(() => order.push('tweaks'));
    await new DataRegistry(settings(0b111), p).apply({ extensions: {}, keybindings: {}, tweaks: {} });
    expect(order).toEqual(['extensions', 'keybindings', 'tweaks']);
    expect(p.extensions.apply).toHaveBeenCalledWith({});
  });

  it('never applies an absent section (an empty backup must not uninstall extensions)', async () => {
    const p = providers();
    await new DataRegistry(settings(0b111), p).apply({ tweaks: { '/t/': 'x' } });
    expect(p.extensions.apply).not.toHaveBeenCalled();
    expect(p.keybindings.apply).not.toHaveBeenCalled();
    expect(p.tweaks.apply).toHaveBeenCalledWith({ '/t/': 'x' });
  });

  it('does not apply disabled sections', async () => {
    const p = providers();
    await new DataRegistry(settings(0b010), p).apply({ extensions: {}, keybindings: { '/k/': 'x' }, tweaks: {} });
    expect(p.extensions.apply).not.toHaveBeenCalled();
    expect(p.tweaks.apply).not.toHaveBeenCalled();
    expect(p.keybindings.apply).toHaveBeenCalledWith({ '/k/': 'x' });
  });
});
