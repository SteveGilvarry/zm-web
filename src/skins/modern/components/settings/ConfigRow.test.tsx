/**
 * One row of the Options config table: the name + prompt, the collapsible
 * help text, the value cell (display → inline editor), the "reset to
 * default" affordance and the read-only / secret / dirty variants.
 */
import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import { makeConfig } from '@/test/fixtures';
import type { ZmConfig } from '@/types';
import { ConfigRow } from './ConfigRow';

type Props = Partial<Parameters<typeof ConfigRow>[0]>;

function mount(config: Partial<ZmConfig> = {}, props: Props = {}) {
  const handlers = {
    onEditValueChange: vi.fn(),
    onStartEdit: vi.fn(),
    onSave: vi.fn(),
    onCancel: vi.fn(),
  };
  const result = renderWithProviders(
    <table>
      <tbody>
        <ConfigRow
          config={makeConfig(config)}
          isEditing={false}
          editValue=""
          isSaving={false}
          {...handlers}
          {...props}
        />
      </tbody>
    </table>,
  );
  return { ...handlers, ...result };
}

describe('ConfigRow — display', () => {
  it('shows the config name, its prompt and its stored value', () => {
    mount({ name: 'ZM_WEB_TITLE', prompt: 'Web site title', value: 'ZoneMinder' });
    expect(screen.getByText('ZM_WEB_TITLE')).toBeInTheDocument();
    expect(screen.getByText('Web site title')).toBeInTheDocument();
    expect(screen.getByText('ZoneMinder')).toHaveAttribute('title', 'ZoneMinder');
  });

  it('renders a boolean value through the display formatter', () => {
    mount({ type: 'boolean', value: '1', hint: null, default_value: 'yes' });
    expect(screen.getByText('enabled')).toBeInTheDocument();
  });

  it('marks a blank value as empty rather than leaving a hole', () => {
    mount({ value: '', default_value: '' });
    expect(screen.getByText('empty')).toBeInTheDocument();
  });

  it('starts an edit when the value is clicked', async () => {
    const user = userEvent.setup();
    const { onStartEdit } = mount({ value: 'ZoneMinder' });
    await user.click(screen.getByText('ZoneMinder'));
    expect(onStartEdit).toHaveBeenCalledOnce();
  });

  it('locks a read-only row: no edit on click, and a labelled lock icon', async () => {
    const user = userEvent.setup();
    const { onStartEdit } = mount({ readonly: 1, value: 'ZoneMinder' });
    await user.click(screen.getByText('ZoneMinder'));
    expect(onStartEdit).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Read-only')).toBeInTheDocument();
  });

  it.each([
    ['a private row', { private: 1, value: 'hunter2' } as Partial<ZmConfig>],
    ['a password-typed row', { type: 'password', value: 'hunter2' } as Partial<ZmConfig>],
  ])('never prints the value of %s', (_label, config) => {
    mount(config);
    expect(screen.getByText('••••••••')).not.toHaveAttribute('title');
    expect(screen.queryByText('hunter2')).not.toBeInTheDocument();
  });
});

describe('ConfigRow — choice hints', () => {
  const LOG_LEVELS = 'None=-6|Audit=-5|Panic=-4|Fatal=-3|Error=-2|Warning=-1|Info=0|Debug=1';

  it('shows a log level by its name, not the stored integer', () => {
    mount({ name: 'ZM_LOG_LEVEL_FILE', type: 'integer', hint: LOG_LEVELS, value: '-1' });
    expect(screen.getByText('Warning')).toBeInTheDocument();
    expect(screen.queryByText('-1')).not.toBeInTheDocument();
  });

  it('edits a log level with a select of level names and hands back the integer', async () => {
    const user = userEvent.setup();
    const { onEditValueChange } = mount(
      { name: 'ZM_LOG_LEVEL_FILE', type: 'integer', hint: LOG_LEVELS, value: '-1' },
      { isEditing: true, editValue: '-1' },
    );
    const select = screen.getByRole('combobox', { name: 'ZM_LOG_LEVEL_FILE' });
    expect(screen.getByRole('option', { name: 'Warning' })).toHaveProperty('selected', true);
    await user.selectOptions(select, 'Info');
    expect(onEditValueChange).toHaveBeenCalledWith('0');
  });

  it('edits HTTP_VERSION with a select of its two choices', () => {
    mount({ name: 'ZM_HTTP_VERSION', type: 'string', hint: '1.1|1.0', value: '1.1' }, { isEditing: true, editValue: '1.1' });
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['1.1', '1.0']);
  });
});

describe('ConfigRow — help', () => {
  it('toggles the help row and flips its button label', async () => {
    const user = userEvent.setup();
    mount({ help: '  Title used in the web interface.  ' });
    const toggle = screen.getByRole('button', { name: 'Show help' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Title used in the web interface.')).not.toBeInTheDocument();

    await user.click(toggle);
    expect(screen.getByRole('button', { name: 'Hide help' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Title used in the web interface.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Hide help' }));
    expect(screen.queryByText('Title used in the web interface.')).not.toBeInTheDocument();
  });

  it('offers no toggle when the row has no help text', () => {
    mount({ help: null });
    expect(screen.queryByRole('button', { name: /help/i })).not.toBeInTheDocument();
  });
});

describe('ConfigRow — reset to default', () => {
  const changed = { name: 'ZM_WEB_TITLE', value: 'Cameras', default_value: 'ZoneMinder' };

  it('offers a reset only once the value differs from the default', async () => {
    const user = userEvent.setup();
    const onReset = vi.fn();
    mount(changed, { onReset });
    const reset = screen.getByRole('button', { name: 'Reset ZM_WEB_TITLE to default' });
    expect(reset).toHaveAttribute('title', 'Reset to default (ZoneMinder)');
    await user.click(reset);
    expect(onReset).toHaveBeenCalledOnce();
  });

  it('hides the reset when the row is already at its default', () => {
    mount({ value: 'ZoneMinder', default_value: 'ZoneMinder' }, { onReset: vi.fn() });
    expect(screen.queryByRole('button', { name: /Reset/ })).not.toBeInTheDocument();
  });

  it('hides the reset when the caller supplies no handler, or the row is read-only', () => {
    const { unmount } = mount(changed);
    expect(screen.queryByRole('button', { name: /Reset/ })).not.toBeInTheDocument();
    unmount();

    mount({ ...changed, readonly: 1 }, { onReset: vi.fn() });
    expect(screen.queryByRole('button', { name: /Reset/ })).not.toBeInTheDocument();
  });

  it('masks the default in the tooltip for a secret row, and disables while saving', () => {
    mount(
      { ...changed, private: 1 },
      { onReset: vi.fn(), isSaving: true },
    );
    const reset = screen.getByRole('button', { name: 'Reset ZM_WEB_TITLE to default' });
    expect(reset).toHaveAttribute('title', 'Reset to default (••••)');
    expect(reset).toBeDisabled();
  });
});

describe('ConfigRow — pending "save all" value', () => {
  it('shows the typed-but-unwritten value with an unsaved badge', () => {
    mount({ value: 'ZoneMinder' }, { dirtyValue: 'Cameras' });
    expect(screen.getByText('Cameras')).toHaveAttribute('title', 'Cameras');
    expect(screen.getByText('unsaved')).toBeInTheDocument();
    expect(screen.queryByText('ZoneMinder')).not.toBeInTheDocument();
  });

  it('masks a dirty secret value too', () => {
    mount({ type: 'password', value: 'old' }, { dirtyValue: 'hunter2' });
    expect(screen.getByText('••••••••')).toBeInTheDocument();
    expect(screen.queryByText('hunter2')).not.toBeInTheDocument();
  });
});

describe('ConfigRow — editing', () => {
  it('edits through the typed input and commits with Enter or the Save button', async () => {
    const user = userEvent.setup();
    const { onEditValueChange, onSave } = mount(
      { name: 'ZM_WEB_TITLE', value: 'ZoneMinder' },
      { isEditing: true, editValue: 'Cameras' },
    );
    const input = screen.getByRole('textbox');
    expect(input).toHaveValue('Cameras');

    await user.type(input, '!');
    expect(onEditValueChange).toHaveBeenCalledWith('Cameras!');

    await user.keyboard('{Enter}');
    expect(onSave).toHaveBeenCalledOnce();

    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).toHaveBeenCalledTimes(2);
  });

  it('abandons the edit on Escape', async () => {
    const user = userEvent.setup();
    const { onCancel } = mount({}, { isEditing: true, editValue: 'Cameras' });
    await user.type(screen.getByRole('textbox'), '{Escape}');
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it('surfaces a pattern error and blocks Save on it', () => {
    mount(
      { name: 'ZM_MAX_RESTART_DELAY', type: 'integer' },
      { isEditing: true, editValue: 'abc', editError: 'Value does not match the required pattern ^\\d+$' },
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Value does not match the required pattern');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('blocks Save while the write is in flight', () => {
    mount({}, { isEditing: true, editValue: 'Cameras', isSaving: true });
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });
});

describe('ConfigRow — locks', () => {
  it('shows a conf-file row with the file named and no way to edit it', async () => {
    const user = userEvent.setup();
    const { onStartEdit } = mount(
      { name: 'ZM_PATH_FFMPEG', value: '/usr/bin/ffmpeg', source: 'file', source_file: '/etc/zm/conf.d/01-system-paths.conf' },
      { lock: 'file' },
    );
    expect(screen.getByTestId('config-lock-note')).toHaveTextContent('Set by the system owner in /etc/zm/conf.d/01-system-paths.conf.');
    expect(screen.getByLabelText('Read-only')).toBeInTheDocument();
    await user.click(screen.getByText('/usr/bin/ffmpeg'));
    expect(onStartEdit).not.toHaveBeenCalled();
  });

  it('says what a row needs while its requirement is unmet, and hides reset', () => {
    mount(
      { name: 'ZM_AUTH_HASH_TTL', value: '5', default_value: '2', requires: 'ZM_OPT_USE_AUTH=1;ZM_AUTH_RELAY=hashed' },
      { lock: 'requires', onReset: vi.fn() },
    );
    expect(screen.getByTestId('config-lock-note')).toHaveTextContent('Needs ZM_OPT_USE_AUTH=1, ZM_AUTH_RELAY=hashed');
    expect(screen.queryByRole('button', { name: /Reset/ })).toBeNull();
  });

  it('masks a secret set in a file', () => {
    mount({ name: 'ZM_AUTH_HASH_SECRET', private: 1, value: 'abc', source: 'file', source_file: '/etc/zm/zm.conf' }, { lock: 'file' });
    expect(screen.getByTestId('config-lock-note')).toHaveTextContent('The value is not shown.');
    expect(screen.queryByText('abc')).toBeNull();
  });

  it('reads a boolean word from a conf file as on', () => {
    mount({ type: 'boolean', value: 'yes', hint: null, source: 'file', source_file: '/etc/zm/zm.conf' }, { lock: 'file' });
    expect(screen.getByText('enabled')).toBeInTheDocument();
  });

  it('lets the lock, not the row flag, decide when one is given', async () => {
    const user = userEvent.setup();
    const { onStartEdit } = mount({ value: 'Cams', readonly: 1 }, { lock: null });
    await user.click(screen.getByText('Cams'));
    expect(onStartEdit).toHaveBeenCalled();
  });
});
