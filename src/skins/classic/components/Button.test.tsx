import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ClassicButton } from './Button';

describe('ClassicButton disabledReason', () => {
  it('renders disabled with the reason as its title', () => {
    render(<ClassicButton title="Add Monitor" disabledReason="Not allowed">Add</ClassicButton>);
    const button = screen.getByRole('button', { name: 'Add' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('title', 'Not allowed');
  });

  it('keeps its own title and state without a reason', () => {
    render(<ClassicButton title="Add Monitor">Add</ClassicButton>);
    const button = screen.getByRole('button', { name: 'Add' });
    expect(button).toBeEnabled();
    expect(button).toHaveAttribute('title', 'Add Monitor');
  });
});
