import { describe, expect, it } from 'bun:test';
import { businessHours, openingHours } from '../src/data/businessHours';
import { homepageBusinessSchema } from '../src/data/homepageSchema';

describe('owner-confirmed operating hours', () => {
  it('uses 07:00–17:00 Monday through Saturday, including search information', () => {
    expect(businessHours.mondayToSaturday).toEqual({ opens: '07:00', closes: '17:00' });
    expect(openingHours[0]).toBe('Mo-Sa 07:00-17:00');
    expect(homepageBusinessSchema.openingHoursSpecification[0]).toMatchObject({
      dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
      opens: '07:00',
      closes: '17:00',
    });
  });
});