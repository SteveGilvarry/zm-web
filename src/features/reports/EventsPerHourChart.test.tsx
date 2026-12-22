import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { axisTicks } from './axisTicks';
import { EventsPerHourChart } from './EventsPerHourChart';

describe('axisTicks', () => {
  it.each([
    [0, [0, 1]],
    [4, [0, 1, 2, 3, 4]],
    [655, [0, 200, 400, 600, 800]],
    [1000, [0, 200, 400, 600, 800, 1000]],
  ])('reaches %d in even round steps', (max, ticks) => {
    expect(axisTicks(max)).toEqual(ticks);
  });
});

describe('EventsPerHourChart', () => {
  it('labels the axis with plain numbers and names their unit', () => {
    const seconds = new Array<number>(24).fill(0);
    seconds[10] = 1000;
    render(<EventsPerHourChart buckets={[{ date: '2026-06-03', seconds }]} />);
    const chart = screen.getByRole('img', { name: 'Events per hour, grouped by date' });
    const labels = [...chart.querySelectorAll('text')].map((el) => el.textContent);
    expect(labels.slice(0, 6)).toEqual(['0', '200', '400', '600', '800', '1,000']);
    expect(screen.getByText('Seconds recorded in each hour of the day, one line for each date.')).toBeInTheDocument();
  });
});
