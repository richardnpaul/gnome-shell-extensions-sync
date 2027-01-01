import {
  APP_ID,
  BUSY_ERROR,
  EXTENSION_UUID,
  INTERFACE_NAME,
  INTERFACE_XML,
  OBJECT_PATH,
  Operation,
  OperationResult,
  isOperation,
  isOperationResult,
} from '../../src/shared/dbus.js';

describe('shared/dbus', () => {
  it('uses org.gnome.Shell.Extensions prefixed names', () => {
    expect(APP_ID).toBe('org.gnome.Shell.Extensions.ExtensionsSync');
    expect(INTERFACE_NAME).toBe('org.gnome.Shell.Extensions.ExtensionsSync');
    expect(OBJECT_PATH).toBe('/org/gnome/Shell/Extensions/ExtensionsSync');
    expect(BUSY_ERROR).toBe('org.gnome.Shell.Extensions.ExtensionsSync.Error.Busy');
    expect(EXTENSION_UUID).toBe('extensions-sync@richardnpaul.github.com');
  });

  it('declares only the enumerated contract in the interface XML', () => {
    expect(INTERFACE_XML).toBe(
      [
        '<node>',
        '  <interface name="org.gnome.Shell.Extensions.ExtensionsSync">',
        '    <method name="Save" />',
        '    <method name="Read" />',
        '    <method name="Quit" />',
        '    <property name="Busy" type="b" access="read" />',
        '    <signal name="OperationFinished">',
        '      <arg name="operation" type="s" />',
        '      <arg name="result" type="s" />',
        '    </signal>',
        '  </interface>',
        '</node>',
      ].join('\n'),
    );
  });

  it('enumerates operations and results', () => {
    expect(Operation.SAVE).toBe('save');
    expect(Operation.READ).toBe('read');
    expect(OperationResult.SUCCESS).toBe('success');
    expect(OperationResult.FAILURE).toBe('failure');
  });

  it.each([
    ['save', true],
    ['read', true],
    ['SAVE', false],
    ['delete', false],
    ['', false],
    [1, false],
    [undefined, false],
  ])('isOperation(%j) is %s', (value, expected) => {
    expect(isOperation(value)).toBe(expected);
  });

  it.each([
    ['success', true],
    ['failure', true],
    ['<b>pwned</b>', false],
    ['', false],
    [true, false],
    [null, false],
  ])('isOperationResult(%j) is %s', (value, expected) => {
    expect(isOperationResult(value)).toBe(expected);
  });
});
