// Shared advertised hours; booking availability is confirmed separately by the team.
export const businessHours = {
  mondayToSaturday: { opens: '07:00', closes: '17:00' },
  sunday: { opens: '08:00', closes: '16:00' },
};

export const openingHours = [
  `Mo-Sa ${businessHours.mondayToSaturday.opens}-${businessHours.mondayToSaturday.closes}`,
  `Su ${businessHours.sunday.opens}-${businessHours.sunday.closes}`,
];

export const businessHoursText = `Monday–Saturday ${businessHours.mondayToSaturday.opens}–${businessHours.mondayToSaturday.closes}, Sunday ${businessHours.sunday.opens}–${businessHours.sunday.closes}`;