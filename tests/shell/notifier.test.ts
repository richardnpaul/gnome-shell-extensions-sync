import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { Operation, OperationResult } from '../../src/shared/dbus.js';
import { Notifier } from '../../src/shell/notifier.js';
import { FakeSettings } from '../mocks/gio.js';

const settings = (provider: number, show = true) => {
  const s = new FakeSettings();
  s.values = { provider, 'show-notifications': show };
  return s as any;
};

describe('Notifier', () => {
  it.each([
    [0, Operation.SAVE, OperationResult.SUCCESS, 'T(Settings successfully saved to %s)'.replace('%s', 'GitHub')],
    [1, Operation.SAVE, OperationResult.SUCCESS, 'T(Settings successfully saved to GitLab)'],
    [2, Operation.SAVE, OperationResult.SUCCESS, 'T(Settings successfully saved to T(Local))'],
    [
      0,
      Operation.SAVE,
      OperationResult.FAILURE,
      'T(Error occured while saving settings to GitHub. Please check the logs.)',
    ],
    [0, Operation.READ, OperationResult.SUCCESS, 'T(Extensions are updated. Please reload Gnome Shell)'],
    [
      2,
      Operation.READ,
      OperationResult.FAILURE,
      'T(Error occured while reading settings from T(Local). Please check the logs.)',
    ],
  ])('provider %i: %s %s shows %j', (provider, operation, result, message) => {
    new Notifier(settings(provider)).notify(operation, result);
    expect(Main.notify).toHaveBeenCalledWith(message);
  });

  it('uses a placeholder name for an unknown provider', () => {
    new Notifier(settings(9)).notify(Operation.SAVE, OperationResult.SUCCESS);
    expect(Main.notify).toHaveBeenCalledWith('T(Settings successfully saved to ?)');
  });

  it('only logs when notifications are disabled', () => {
    new Notifier(settings(0, false)).notify(Operation.SAVE, OperationResult.SUCCESS);
    expect(Main.notify).not.toHaveBeenCalled();
    expect(console.debug).toHaveBeenCalledWith('[extensions-sync] [notifier] notifications are disabled: save success');
  });
});
