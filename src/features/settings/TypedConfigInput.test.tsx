import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ZmConfig } from '@/types';
import { TypedConfigInput } from './TypedConfigInput';
import { formatConfigValue, humanizeIdent } from './configFormat';

function cfg(over: Partial<ZmConfig>): ZmConfig {
  return {
    id: 1, name: 'ZM_SAMPLE', value: '', type: 'string',
    category: 'system', readonly: 0, private: 0, system: 1, source: 'db',
    ...over,
  };
}

describe('humanizeIdent', () => {
  it('title-cases a single lowercase token', () => {
    expect(humanizeIdent('system')).toBe('System');
    expect(humanizeIdent('logging')).toBe('Logging');
  });
  it('splits snake_case and dash-separated identifiers', () => {
    expect(humanizeIdent('highbandwidth')).toBe('Highbandwidth');
    expect(humanizeIdent('high_bandwidth')).toBe('High Bandwidth');
    expect(humanizeIdent('high-bandwidth')).toBe('High Bandwidth');
  });
  it('keeps acronyms uppercase', () => {
    expect(humanizeIdent('mqtt')).toBe('MQTT');
    expect(humanizeIdent('onvif')).toBe('ONVIF');
    expect(humanizeIdent('http_api')).toBe('HTTP API');
    expect(humanizeIdent('x10')).toBe('X10');
  });
  it('handles mixed acronyms and words', () => {
    expect(humanizeIdent('zm_path')).toBe('ZM Path');
    expect(humanizeIdent('jpeg_quality')).toBe('JPEG Quality');
  });
  it('round-trips enum tokens through dropdown labels', () => {
    expect(humanizeIdent('hashed')).toBe('Hashed');
    expect(humanizeIdent('plain')).toBe('Plain');
    expect(humanizeIdent('none')).toBe('None');
    expect(humanizeIdent('builtin')).toBe('Builtin');
    expect(humanizeIdent('remote')).toBe('Remote');
  });
});

describe('TypedConfigInput — widget selection', () => {
  it('renders a checkbox for type=boolean', () => {
    render(<TypedConfigInput config={cfg({ type: 'boolean' })} value="1" onChange={() => {}} />);
    const cb = screen.getByRole('checkbox') as HTMLInputElement;
    expect(cb.checked).toBe(true);
    expect(screen.getByText('enabled')).toBeInTheDocument();
  });

  it('boolean unchecked when value is "0"', () => {
    render(<TypedConfigInput config={cfg({ type: 'boolean' })} value="0" onChange={() => {}} />);
    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(false);
    expect(screen.getByText('disabled')).toBeInTheDocument();
  });

  it('toggles checkbox emits "1"/"0" string', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<TypedConfigInput config={cfg({ type: 'boolean' })} value="0" onChange={onChange} />);
    await user.click(screen.getByRole('checkbox'));
    expect(onChange).toHaveBeenCalledWith('1');
  });

  it('renders type="number" with step=1 for type=integer', () => {
    const { container } = render(
      <TypedConfigInput config={cfg({ type: 'integer' })} value="42" onChange={() => {}} />,
    );
    const input = container.querySelector('input')!;
    expect(input.type).toBe('number');
    expect(input.step).toBe('1');
    expect(input.value).toBe('42');
  });

  it('renders type="number" with step="any" for type=decimal', () => {
    const { container } = render(
      <TypedConfigInput config={cfg({ type: 'decimal' })} value="1.5" onChange={() => {}} />,
    );
    const input = container.querySelector('input')!;
    expect(input.step).toBe('any');
  });

  it('renders type="password" for type=password', () => {
    const { container } = render(
      <TypedConfigInput config={cfg({ type: 'password' })} value="hunter2" onChange={() => {}} />,
    );
    expect(container.querySelector('input')!.type).toBe('password');
  });

  it('renders a textarea for type=text', () => {
    const { container } = render(
      <TypedConfigInput config={cfg({ type: 'text' })} value="multi\nline" onChange={() => {}} />,
    );
    expect(container.querySelector('textarea')).not.toBeNull();
  });

  it('renders a hex-patterned text input for type=hexadecimal', () => {
    const { container } = render(
      <TypedConfigInput config={cfg({ type: 'hexadecimal' })} value="0xff00ff" onChange={() => {}} />,
    );
    const input = container.querySelector('input')!;
    expect(input.type).toBe('text');
    expect(input.pattern).toBe('(0x)?[0-9A-Fa-f]+');
  });

  it('renders a <select> for type=string with pipe-separated hint', () => {
    render(
      <TypedConfigInput
        config={cfg({ type: 'string', hint: 'hashed|plain|none' })}
        value="hashed"
        onChange={() => {}}
      />,
    );
    const select = screen.getByRole('combobox') as HTMLSelectElement;
    expect(select.value).toBe('hashed');
    // Three enum options.
    const opts = Array.from(select.options).map((o) => o.value);
    expect(opts).toEqual(expect.arrayContaining(['hashed', 'plain', 'none']));
  });

  it('hands a choice list to renderSelect, but keeps legacy\'s radios for three or fewer', () => {
    const slot = vi.fn(() => <span data-testid="slot" />);
    const { unmount } = render(
      <TypedConfigInput
        id="ZM_LOG_LEVEL_SYSLOG"
        config={cfg({ type: 'string', hint: 'a|b|c|d' })}
        value="b"
        onChange={() => {}}
        variant="legacy"
        disabled
        renderSelect={slot}
      />,
    );
    expect(screen.getByTestId('slot')).toBeInTheDocument();
    expect(slot).toHaveBeenCalledWith(expect.objectContaining({
      id: 'ZM_LOG_LEVEL_SYSLOG', value: 'b', disabled: true,
      options: [{ value: 'a', label: 'a' }, { value: 'b', label: 'b' }, { value: 'c', label: 'c' }, { value: 'd', label: 'd' }],
    }));
    unmount();
    slot.mockClear();
    render(
      <TypedConfigInput config={cfg({ type: 'string', hint: 'a|b' })} value="a" onChange={() => {}} variant="legacy" renderSelect={slot} />,
    );
    expect(slot).not.toHaveBeenCalled();
    expect(screen.getAllByRole('radio')).toHaveLength(2);
  });

  it('draws HTTP_VERSION (string, `1.1|1.0`) as two radios in legacy', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <TypedConfigInput
        id="ZM_HTTP_VERSION"
        config={cfg({ name: 'ZM_HTTP_VERSION', type: 'string', hint: '1.1|1.0' })}
        value="1.1"
        onChange={onChange}
        variant="legacy"
      />,
    );
    expect(screen.getByRole('radiogroup', { name: 'HTTP_VERSION' })).toBeInTheDocument();
    expect(screen.getAllByRole('radio')).toHaveLength(2);
    expect(screen.getByRole('radio', { name: '1.1' })).toBeChecked();
    await user.click(screen.getByRole('radio', { name: '1.0' }));
    expect(onChange).toHaveBeenCalledWith('1.0');
  });

  it('draws WEB_BUTTON_STYLE (`icons+text|icons|text`) as three radios in legacy', () => {
    render(
      <TypedConfigInput
        config={cfg({ name: 'ZM_WEB_BUTTON_STYLE', type: 'string', hint: 'icons+text|icons|text' })}
        value="icons"
        onChange={() => {}}
        variant="legacy"
      />,
    );
    expect(screen.getAllByRole('radio').map((r) => (r as HTMLInputElement).value)).toEqual(['icons+text', 'icons', 'text']);
    expect(screen.getByRole('radio', { name: 'icons' })).toBeChecked();
  });

  it('draws LOG_LEVEL_FILE (integer, Name=value) as a select of level names that saves the integer', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <TypedConfigInput
        config={cfg({
          name: 'ZM_LOG_LEVEL_FILE', type: 'integer',
          hint: 'None=-6|Audit=-5|Panic=-4|Fatal=-3|Error=-2|Warning=-1|Info=0|Debug=1',
        })}
        value="-1"
        onChange={onChange}
      />,
    );
    const select = screen.getByRole('combobox') as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.text))
      .toEqual(['None', 'Audit', 'Panic', 'Fatal', 'Error', 'Warning', 'Info', 'Debug']);
    expect(select.selectedOptions[0].text).toBe('Warning');
    await user.selectOptions(select, 'Debug');
    expect(onChange).toHaveBeenCalledWith('1');
  });

  it('hands LOG_LEVEL_FILE to the classic select slot with the level names', () => {
    const slot = vi.fn(() => <span data-testid="slot" />);
    render(
      <TypedConfigInput
        config={cfg({ type: 'integer', hint: 'None=-6|Audit=-5|Panic=-4|Fatal=-3|Error=-2|Warning=-1|Info=0|Debug=1' })}
        value="0"
        onChange={() => {}}
        variant="legacy"
        renderSelect={slot}
      />,
    );
    expect(slot).toHaveBeenCalledWith(expect.objectContaining({
      value: '0',
      options: expect.arrayContaining([{ value: '0', label: 'Info' }, { value: '-6', label: 'None' }]),
    }));
  });

  it('keeps a stored level the hint does not list, after the hint\'s choices', () => {
    render(
      <TypedConfigInput
        config={cfg({ type: 'integer', hint: 'None=-6|Audit=-5|Panic=-4|Fatal=-3|Error=-2|Warning=-1|Info=0|Debug=1' })}
        value="5"
        onChange={() => {}}
      />,
    );
    const select = screen.getByRole('combobox') as HTMLSelectElement;
    expect(select.value).toBe('5');
    expect(Array.from(select.options).map((o) => o.value).at(-1)).toBe('5');
  });

  it('keeps a stored value outside a radio hint as its own checked radio', () => {
    render(
      <TypedConfigInput config={cfg({ type: 'string', hint: '1.1|1.0' })} value="2" onChange={() => {}} variant="legacy" />,
    );
    expect(screen.getAllByRole('radio')).toHaveLength(3);
    expect(screen.getByRole('radio', { name: '2' })).toBeChecked();
  });

  it('renders text input for type=string when hint is not enum-shaped', () => {
    const { container } = render(
      <TypedConfigInput config={cfg({ type: 'string', hint: 'string' })} value="abc" onChange={() => {}} />,
    );
    const input = container.querySelector('input')!;
    expect(input.type).toBe('text');
  });

  it('committed via Enter key on text inputs', async () => {
    const user = userEvent.setup();
    const onCommit = vi.fn();
    render(
      <TypedConfigInput config={cfg({ type: 'string' })} value="abc" onChange={() => {}} onCommit={onCommit} />,
    );
    const input = screen.getByDisplayValue('abc');
    input.focus();
    await user.keyboard('{Enter}');
    expect(onCommit).toHaveBeenCalled();
  });

  it('cancelled via Escape', async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    render(
      <TypedConfigInput config={cfg({ type: 'string' })} value="abc" onChange={() => {}} onCancel={onCancel} />,
    );
    screen.getByDisplayValue('abc').focus();
    await user.keyboard('{Escape}');
    expect(onCancel).toHaveBeenCalled();
  });
});

describe('formatConfigValue', () => {
  it('boolean 1 renders as "enabled"', () => {
    expect(formatConfigValue(cfg({ type: 'boolean', value: '1' }))).toBe('enabled');
  });
  it('boolean 0 renders as "disabled"', () => {
    expect(formatConfigValue(cfg({ type: 'boolean', value: '0' }))).toBe('disabled');
  });
  it('passwords are masked with bullets', () => {
    expect(formatConfigValue(cfg({ type: 'password', value: 'secret123' }))).toBe('••••••••');
  });
  it('empty password renders as empty (caller decides placeholder)', () => {
    expect(formatConfigValue(cfg({ type: 'password', value: '' }))).toBe('');
  });
  it('strings, integers, etc render their raw value', () => {
    expect(formatConfigValue(cfg({ type: 'string', value: 'abc' }))).toBe('abc');
    expect(formatConfigValue(cfg({ type: 'integer', value: '42' }))).toBe('42');
  });
});
