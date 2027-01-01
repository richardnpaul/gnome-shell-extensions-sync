import type Gio from 'gi://Gio';
import { gettext as _ } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { Operation, OperationResult } from '../shared/dbus.js';
import { SyncProviderType } from '../shared/settings.js';
import { format, logger } from '../shared/utils.js';

const log = logger('notifier');

/** Builds every user-facing message from enumerated status values; nothing comes from the app. */
export class Notifier {
  constructor(private readonly settings: Gio.Settings) {}

  notify(operation: Operation, result: OperationResult): void {
    if (!this.settings.get_boolean('show-notifications')) {
      log.debug(`notifications are disabled: ${operation} ${result}`);
      return;
    }
    Main.notify(this.message(operation, result));
  }

  private message(operation: Operation, result: OperationResult): string {
    const provider = this.providerName();
    if (operation === Operation.SAVE) {
      return result === OperationResult.SUCCESS
        ? format(_('Settings successfully saved to %s'), provider)
        : format(_('Error occured while saving settings to %s. Please check the logs.'), provider);
    }
    return result === OperationResult.SUCCESS
      ? _('Extensions are updated. Please reload Gnome Shell')
      : format(_('Error occured while reading settings from %s. Please check the logs.'), provider);
  }

  private providerName(): string {
    switch (this.settings.get_enum('provider')) {
      case SyncProviderType.GITHUB:
        return 'GitHub';
      case SyncProviderType.GITLAB:
        return 'GitLab';
      case SyncProviderType.LOCAL:
        return _('Local');
      default:
        return '?';
    }
  }
}
