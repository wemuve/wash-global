# Roadmap

## Metadata cleanup
- [x] Remove duplicate route metadata and isolate homepage schemas; verified homepage, SolarCare, Car Detailing and Pools plus homepage-to-SolarCare navigation (publish pending)

## SEO and visitor growth
- [x] Fix missing worker-dashboard description and homepage social title; verified in preview
- [ ] Refine homepage search title/description (awaiting approval of scan opportunity)
- [x] Review connected TikTok and recommend a first-customer approach: current booking link with tracking, real car-detailing clips, local captions and enquiry/paid-booking measurement

## SolarCare
- [x] Update dedicated SolarCare title, description and Service schema; preview verified, Google reports Submitted and indexed (metadata publish pending)
- [x] Addendum: extend estimator with SolarCare inputs and approval-controlled admin pricing
- [x] Addendum: test independent calculations, regression and live sitemap/indexing; deliver verified report
- [x] Add SolarCare page, five packages, enquiry form and private optional photo
- [x] Add navigation, contextual service links, metadata and sitemap entry
- [x] Prepare eight-topic editorial plan and implementation report
- [x] Test mobile layouts, real enquiry delivery and existing public pages
- [x] Publish SolarCare, verify live content and submit updated sitemap in Search Console
- [ ] Search Console official live URL test and Request indexing (connector cannot perform these)
- [ ] Approve SolarCare operating rates (requires actual pilot costs from WeWash)
- [ ] Enable SolarCare owner-email notifications (requires verified sending domain)

- [x] Rebuild price estimator with deterministic engine (base × condition, then add-ons, then transport)
- [x] Mobile service vs customer drop-off (drop-off = K0 transport)
- [x] Automated pricing tests (5 cases)
- [x] Fill Privacy and Terms with real Zambian data protection policy + contact details
- [x] Book Now: date, service, payment confirmation, WhatsApp booking link
- [ ] Manual: submit Search Console removal for the lovable.app prefix
- [x] Replace homepage and Services testimonials with the three verified Google reviews and ratings
- [x] Add honest review and aggregate-rating structured data to homepage and Services
- [x] Place uploaded maid image/video and facility-management hotel/window photos

## Marketing plan execution
- [x] Homepage: verified Google rating, removed unsupported jobs counter, general vs deep cleaning prices
- [x] Removed voice assistant from quote page and customer dashboard
- [x] Align advertised opening hours and search information with owner-confirmed 07:00–17:00 Monday–Saturday; retain existing Sunday hours
- [ ] Owner actions: TikTok bio link, Google job post and review requests, personal outreach

## Quote to booking
- [x] Quote page order step: pick a free start time, place the order, see the confirmed time (tested with a real order, then removed)
- [x] All booking forms save through one checked route with no double-booking (direct visitor saves were being refused)
- [ ] Crew capacity per start time: using 1 until the owner answers

## Growth Engine (Mautic)
- [x] Marketing contacts, permissions and a once-only business event queue fed by enquiries, bookings, quotes and invoices
- [x] Optional marketing permission on Contact, Elderly Support, SolarCare, quote order and Book Now forms
- [x] Staff-only Mautic sync with duplicate checks and retries; admin Growth Engine tab
- [x] Tested: unit tests, five forms as a visitor, access rules, admin tab (temporary test admin)
- [ ] Connect a live Mautic (needs Mautic installed plus its address and API login) and test against it
- [ ] Automatic sending on a schedule, Mautic opt-out webhooks, n8n/WhatsApp marketing flows and campaigns (need live Mautic; brief sections after 9.I were cut off in the upload)
- [ ] job/customer events not yet covered: customer.reviewed, customer.service_due

## Google reviews
- [x] Site shows all Google reviews and Google's rating automatically (refreshed four times a day); tested with a real scheduled refresh
