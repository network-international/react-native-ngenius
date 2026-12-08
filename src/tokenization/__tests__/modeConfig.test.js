const { resolveModeConfig } = require('../modeConfig');

it('defaults to full screen with blur on', () => {
  expect(resolveModeConfig()).toMatchObject({ presentation: 'fullscreen', backdropBlur: true });
});
it.each([['full', 'fullscreen'], ['half', 'bottomSheet']])('maps %s to the native presentation', (screenLayout, presentation) => {
  expect(resolveModeConfig({ screenLayout }).presentation).toBe(presentation);
});
it.each([['on', true], ['off', false]])('honours blur %s', (blur, backdropBlur) => {
  expect(resolveModeConfig({ screenLayout: 'half', blur }).backdropBlur).toBe(backdropBlur);
});
it('accepts the team example bluer spelling while preferring blur', () => {
  expect(resolveModeConfig({ bluer: 'off' }).backdropBlur).toBe(false);
  expect(resolveModeConfig({ blur: 'on', bluer: 'off' }).backdropBlur).toBe(true);
});
it.each([undefined, null, [], { screenLayout: 'unknown', blur: false }])('uses defaults for invalid local settings (%j)', config => {
  expect(resolveModeConfig(config)).toMatchObject({ presentation: 'fullscreen', backdropBlur: true });
});
it('does not accept session behaviour or former appearance overrides from SDK settings', () => {
  expect(resolveModeConfig({ tokenType: 'ONCE_OFF', skipConsent: true, addCardsBeforePay: true,
    finalScreen: 'no_show', presentation: 'bottomSheet', backdropBlur: false,
    labels: { payByCard: 'Injected' }, sectionOrder: ['card'], showSecurityNote: true }))
    .toEqual(resolveModeConfig());
});
