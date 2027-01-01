/**
 * The D-Bus contract between the extension (shell process) and the app.
 *
 * Nothing in this contract carries credentials, file contents or free-form
 * text: status is reported only through the enumerations below.
 */

export const EXTENSION_UUID = 'extensions-sync@richardnpaul.github.com';

export const APP_ID = 'org.gnome.Shell.Extensions.ExtensionsSync';
export const INTERFACE_NAME = APP_ID;
export const OBJECT_PATH = '/org/gnome/Shell/Extensions/ExtensionsSync';
export const BUSY_ERROR = `${APP_ID}.Error.Busy`;

export enum Operation {
  SAVE = 'save',
  READ = 'read',
}

export enum OperationResult {
  SUCCESS = 'success',
  FAILURE = 'failure',
}

export const INTERFACE_XML = `<node>
  <interface name="${INTERFACE_NAME}">
    <method name="Save" />
    <method name="Read" />
    <method name="Quit" />
    <property name="Busy" type="b" access="read" />
    <signal name="OperationFinished">
      <arg name="operation" type="s" />
      <arg name="result" type="s" />
    </signal>
  </interface>
</node>`;

export const isOperation = (value: unknown): value is Operation => value === Operation.SAVE || value === Operation.READ;

export const isOperationResult = (value: unknown): value is OperationResult =>
  value === OperationResult.SUCCESS || value === OperationResult.FAILURE;
