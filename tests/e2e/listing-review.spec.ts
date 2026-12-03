import { applicationAlerts } from './fixtures/alerts';
import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import {
  normalizeUsZip,
  readOnlineZipArea,
  withOnlineZipArea,
  US_ZIP_REQUIRED_MESSAGE,
  type OnlineZipArea,
} from '@/lib/online-zip';
import {
  hasListingPrimaryPhoto,
  LISTING_PRIMARY_PHOTO_REQUIRED_MESSAGE,
  isListingLocationMode,
  publicVisitingAddressIssue,
} from '@/lib/listing-review';

const listingId = 'public-business-id';
const accountEmail = 'ana@personal.test';
const businessEmail = 'hello@bakery.test';
const entryPath = `/listings/claim/start?id=${listingId}`;
const reviewPath = `/listings/review?id=${listingId}`;
const locationPath = `/account/profile/address?listingId=${listingId}`;
const wizardSteps = [
  ['address', 'Location'],
  ['desc', 'Description'],
  ['categories', 'Categories'],
  ['contact', 'Private contact'],
  ['social', 'Public links'],
  ['images', 'Photos'],
] as const;
const verificationPath = `/listings/claim?token=claim-token&id=${listingId}`;
const invitationToken = 'ab'.repeat(32);
const invitationReturn = `/listings/invite?id=${listingId}`;
const invitationPath = `${invitationReturn}#token=${invitationToken}`;
const invitationCookie = 'pana_listing_invitation';
const image = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0u8AAAAASUVORK5CYII=',
  'base64'
);
const zipAreas: Record<string, OnlineZipArea> = {
  '33138': {
    postalCode: '33138',
    country: 'US',
    city: 'Miami',
    region: 'FL',
    lat: 25.8521,
    lng: -80.1821,
  },
  '00501': {
    postalCode: '00501',
    country: 'US',
    city: 'Holtsville',
    region: 'NY',
    lat: 40.8154,
    lng: -73.0451,
  },
};

test('listing proof HTTP responses preserve no-referrer through the production proxy', async ({
  request,
}) => {
  for (const path of [
    '/listings/invite',
    '/listings/reminders/stop',
    '/api/listings/invitations',
  ]) {
    const response = await request.get(path);
    expect(response.status()).toBe(
      path === '/api/listings/invitations' ? 400 : 200
    );
    expect(response.headers()['referrer-policy']).toBe('no-referrer');
    expect(response.headers()['cache-control']).toContain('no-store');
    expect(response.headers()['set-cookie']).toBeUndefined();
  }
});

async function fixtures(
  page: Page,
  options: {
    signedIn?: boolean;
    owned?: boolean;
    otherOwner?: boolean;
    wrongAccount?: boolean;
    verification?: 'expired' | 'used';
    addressFailure?: boolean;
    forbiddenRead?: boolean;
    wrongProfileRead?: boolean;
    newAccount?: boolean;
    hasAddress?: boolean;
    unpublished?: boolean;
    invitationError?: 'expired' | 'revoked' | 'contact_changed';
    accountChangesOnAccept?: boolean;
    invitationResponseId?: string;
    invitationPreviewFailure?: boolean;
    refreshState?: 'active' | 'paused' | 'held';
    reviewFailure?: boolean;
    reviewStateFailure?: boolean;
    wrongReviewState?: boolean;
    descriptionFailure?: boolean;
    uploadFailure?: boolean;
    primaryPhoto?: string | null;
    staffSuspended?: boolean;
    admin?: boolean;
    zip?: string | null;
    verifiedZip?: boolean;
    zipLookupUnavailable?: boolean;
  } = {}
) {
  let signedIn = options.signedIn === true;
  const font = process.env.LISTING_REVIEW_VISUAL_FONT
    ? await readFile(process.env.LISTING_REVIEW_VISUAL_FONT)
    : null;
  const fontUrl = font
    ? new URL('/__listing-review-font.woff2', test.info().project.use.baseURL)
        .href
    : null;
  let accountId = options.wrongAccount ? 'wrong-account' : 'review-account';
  let owned = options.owned === true;
  let ownedBy = owned ? accountId : null;
  let currentAccountEmail = accountEmail;
  let switchOnAccept = options.accountChangesOnAccept === true;
  let reviewStateFailure = options.reviewStateFailure === true;
  let zipLookupUnavailable = options.zipLookupUnavailable === true;
  const savedZip = options.zip === undefined ? '33138' : options.zip;
  const savedPrimaryPhoto =
    options.primaryPhoto === undefined
      ? 'https://files.test.invalid/old-logo.png'
      : options.primaryPhoto;
  let used = false;
  const signIns: Record<string, unknown>[] = [];
  const claims: string[] = [];
  const verifications: Record<string, unknown>[] = [];
  const reads: string[] = [];
  const writes: Array<{
    path: string;
    listingId: string | null;
    body: Record<string, unknown>;
  }> = [];
  const switches: string[] = [];
  const invitationContexts: Record<string, unknown>[] = [];
  const invitationLookups: string[] = [];
  const invitationAcceptances: Record<string, unknown>[] = [];
  const reviewConfirmations: Record<string, unknown>[] = [];
  const reminderControls: Record<string, unknown>[] = [];
  const reminderStops: Record<string, unknown>[] = [];
  let remindersOptedOut = false;
  let reviewCycle: Record<string, unknown> | null = options.refreshState
    ? {
        id: 'review-cycle',
        state: options.refreshState,
        reminderCount: options.refreshState === 'paused' ? 4 : 1,
        startedAt: '2026-11-03T12:00:00Z',
        dueAt: '2026-12-03T12:00:00Z',
        pausedAt:
          options.refreshState === 'paused' ? '2026-12-03T12:00:00Z' : null,
        holdReason: options.refreshState === 'held' ? 'mail_failed' : null,
      }
    : null;
  const profile: Record<string, unknown> = {
    id: listingId,
    userId: null,
    name: 'Ana Bakery',
    email: businessEmail,
    active: !options.unpublished && options.refreshState !== 'paused',
    lastReviewedAt: null,
    screenname: null,
    status: { source: 'business_intake' },
    phoneNumber: 'private-business-phone',
    pendingOwnerEmail: 'pending-private@personal.test',
    descriptions: {
      fiveWords: 'Fresh bread and pastries',
      details: 'Our existing description',
      background: 'Our existing background',
      tags: 'bread,coffee',
    },
    categories: { food: true },
    socials: { website: 'https://bakery.test', instagram: 'anabakery' },
    images: {
      primaryCDN: savedPrimaryPhoto,
      gallery1CDN: 'https://files.test.invalid/gallery.png',
    },
    primaryImageCdn: savedPrimaryPhoto,
    onlineOnly: false,
    addressPostalCode: savedZip,
    addressCountry: 'US',
    geo:
      options.verifiedZip !== false && savedZip && zipAreas[savedZip]
        ? { zipArea: zipAreas[savedZip] }
        : null,
    addressLine1: options.hasAddress ? 'An old visiting address' : null,
    addressName: null,
    addressLine2: null,
    addressLine3: null,
    addressHours: null,
    addressGooglePlaceId: null,
    addressLocality: options.hasAddress ? 'Miami' : null,
    addressRegion: options.hasAddress ? 'FL' : null,
    addressLat: options.hasAddress ? '25.8' : null,
    addressLng: options.hasAddress ? '-80.2' : null,
    counties: { miami_dade: true },
  };

  await page.addInitScript(() => localStorage.setItem('i18nextLng', 'en'));
  if (font) {
    await page.route('**/__listing-review-font.woff2', (route) =>
      route.fulfill({ contentType: 'font/woff2', body: font })
    );
  }
  await page.route(
    (url) => url.protocol === 'https:',
    (route) => {
      const url = new URL(route.request().url());
      if (
        url.hostname === 'fonts.googleapis.com' &&
        url.pathname.startsWith('/css')
      ) {
        return route.fulfill({
          contentType: 'text/css',
          body: font
            ? `@font-face { font-family: 'Nunito'; font-style: normal; font-weight: 400 900; font-display: swap; src: url('${fontUrl}') format('woff2'); }`
            : '',
        });
      }
      if (url.hostname === 'files.test.invalid') {
        return route.fulfill({
          contentType: 'image/svg+xml',
          body: `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180" viewBox="0 0 320 180">
            <rect width="320" height="180" rx="18" fill="#303e8c"/>
            <circle cx="60" cy="90" r="32" fill="#f28444"/>
            <text x="60" y="101" text-anchor="middle" fill="#110d0d" font-family="sans-serif" font-size="32" font-weight="700">A</text>
            <text x="108" y="88" fill="#fff7ec" font-family="sans-serif" font-size="25" font-weight="700">Ana Bakery</text>
            <text x="108" y="113" fill="#fff7ec" font-family="sans-serif" font-size="13">SYNTHETIC PREVIEW</text>
          </svg>`,
        });
      }
      if (url.hostname === 'challenges.cloudflare.com') {
        return route.fulfill({
          contentType: 'application/javascript',
          body: `window.turnstile = {
          render: function (element, options) {
            queueMicrotask(function () { options.callback('review-test-token'); });
            return 'review-test-widget';
          }, reset: function () {}, remove: function () {}
        };`,
        });
      }
      return route.abort('blockedbyclient');
    }
  );

  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path === '/api/auth/get-session') {
      await route.fulfill({
        json: signedIn
          ? {
              session: {
                id: 'review-session',
                token: 'review-session-token',
                userId: accountId,
                expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
              },
              user: {
                id: accountId,
                email: currentAccountEmail,
                name: 'Ana Person',
                emailVerified: true,
                isAdmin: options.admin === true,
              },
            }
          : null,
      });
    } else if (path === '/api/auth/sign-out') {
      signedIn = false;
      await route.fulfill({ json: { success: true } });
    } else if (path === '/api/auth/sign-in/magic-link') {
      signIns.push(route.request().postDataJSON() as Record<string, unknown>);
      await route.fulfill({ json: { status: true } });
    } else if (path === '/api/config/turnstile') {
      await route.fulfill({ json: { siteKey: 'listing-review-test-key' } });
    } else if (path === '/api/auth/verify-turnstile') {
      await route.fulfill({ json: { success: true } });
    } else if (path === '/api/user/me') {
      await route.fulfill({
        json: {
          success: true,
          data: {
            zipCode: '33138',
            screenname: options.newAccount ? null : 'anaperson',
            createdAt: options.newAccount
              ? new Date().toISOString()
              : '2025-01-01T00:00:00Z',
            hasManagedListings: owned || !options.newAccount,
          },
        },
      });
    } else if (path === '/api/listings/review') {
      if (route.request().method() === 'GET') {
        if (reviewStateFailure) {
          await route.fulfill({
            status: 503,
            json: { error: 'Review status is temporarily unavailable.' },
          });
        } else if (
          !owned ||
          !signedIn ||
          url.searchParams.get('profileId') !== listingId
        ) {
          await route.fulfill({
            status: 403,
            json: { success: false, error: 'You do not manage that business.' },
          });
        } else {
          await route.fulfill({
            json: {
              profileId: options.wrongReviewState
                ? 'second-business'
                : listingId,
              lastReviewedAt: profile.lastReviewedAt,
              zipVerified: Boolean(
                readOnlineZipArea(
                  profile.geo,
                  profile.addressPostalCode,
                  profile.addressCountry
                )
              ),
              primaryPhotoSaved: hasListingPrimaryPhoto(
                profile.primaryImageCdn
              ),
              remindersOptedOut,
              cycle: reviewCycle,
            },
          });
        }
      } else {
        const body = route.request().postDataJSON() as Record<string, unknown>;
        reviewConfirmations.push(body);
        if (
          options.reviewFailure ||
          body.expectedOwnerId !== accountId ||
          body.expectedOwnerEmail !== currentAccountEmail ||
          body.profileId !== listingId ||
          body.cycleId !== (reviewCycle?.id ?? null)
        ) {
          await route.fulfill({
            status: 409,
            json: {
              success: false,
              error:
                'The review cycle or sign-in changed. Reload before confirming.',
            },
          });
        } else if (body.action === 'confirm' && body.confirmed === true) {
          const zip = normalizeUsZip(profile.addressPostalCode);
          const stored = readOnlineZipArea(
            profile.geo,
            zip,
            profile.addressCountry
          );
          if (!zip || !zipAreas[zip] || (!stored && zipLookupUnavailable)) {
            await route.fulfill({
              status: zip && zipAreas[zip] && zipLookupUnavailable ? 503 : 400,
              json: {
                success: false,
                error: !zip
                  ? US_ZIP_REQUIRED_MESSAGE
                  : zipLookupUnavailable && zipAreas[zip]
                    ? 'ZIP location lookup is temporarily unavailable. Please try again.'
                    : 'We could not recognize that US ZIP. Check the code and try again.',
                field: 'zipcode',
                step: 'address',
              },
            });
            return;
          }
          if (!hasListingPrimaryPhoto(profile.primaryImageCdn)) {
            await route.fulfill({
              status: 400,
              json: {
                success: false,
                error: LISTING_PRIMARY_PHOTO_REQUIRED_MESSAGE,
                field: 'primary',
                step: 'images',
              },
            });
            return;
          }
          const restored =
            options.refreshState === 'paused' && !options.staffSuspended;
          profile.lastReviewedAt = new Date().toISOString();
          profile.addressPostalCode = zip;
          profile.geo = withOnlineZipArea(profile.geo, zipAreas[zip]);
          if (restored) profile.active = true;
          reviewCycle = null;
          await route.fulfill({
            json: {
              success: true,
              profileId: listingId,
              restored,
              reviewedAt: profile.lastReviewedAt,
            },
          });
        } else if (body.action === 'stop_reminders') {
          remindersOptedOut = true;
          if (reviewCycle && reviewCycle.state !== 'paused')
            reviewCycle = {
              ...reviewCycle,
              state: 'held',
              holdReason: 'opted_out',
            };
          await route.fulfill({ json: { success: true } });
        } else if (body.action === 'allow_reminders') {
          remindersOptedOut = false;
          await route.fulfill({ json: { success: true } });
        } else {
          await route.fulfill({
            status: 400,
            json: {
              success: false,
              error: 'Explicit confirmation is required.',
            },
          });
        }
      }
    } else if (path === '/api/listings/review/stop') {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      reminderStops.push(body);
      if (
        body.cycleId !== 'review-cycle' ||
        body.token !== invitationToken ||
        body.action !== 'stop'
      ) {
        await route.fulfill({
          status: 403,
          json: { error: 'This stop-reminders link is not valid.' },
        });
      } else {
        remindersOptedOut = true;
        if (reviewCycle)
          reviewCycle = {
            ...reviewCycle,
            state: 'held',
            holdReason: 'opted_out',
          };
        await route.fulfill({ json: { success: true } });
      }
    } else if (path === `/api/admin/listings/${listingId}/refresh`) {
      if (route.request().method() === 'GET') {
        await route.fulfill({
          json: {
            profile: {
              id: listingId,
              name: profile.name,
              active: profile.active,
              lastReviewedAt: profile.lastReviewedAt,
            },
            cycle: reviewCycle,
            deliveries: [],
          },
        });
      } else {
        const body = route.request().postDataJSON() as Record<string, unknown>;
        reminderControls.push(body);
        reviewCycle = {
          id: 'review-cycle',
          state:
            body.action === 'start'
              ? 'queued'
              : body.action === 'cancel'
                ? 'cancelled'
                : 'held',
          reminderCount: 0,
          startedAt: null,
          dueAt: null,
          pausedAt: null,
          holdReason: null,
        };
        await route.fulfill({ json: { success: true } });
      }
    } else if (path === '/api/listings/invitations/context') {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      invitationContexts.push(body);
      if (
        body.profileId !== listingId ||
        body.token !== invitationToken ||
        options.invitationError
      ) {
        await route.fulfill({
          status: 410,
          json: {
            code: 'invalid_invitation',
            error:
              'This invitation has expired, was replaced or used, or no longer matches the business contact.',
          },
        });
      } else if (owned || options.otherOwner) {
        await route.fulfill({
          status: 409,
          json: {
            code: 'already_claimed',
            error: 'This business is already managed by another account.',
          },
        });
      } else {
        await route.fulfill({
          json: {
            profileId: listingId,
            state: 'available',
            expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
          },
          headers: {
            'Set-Cookie': `${invitationCookie}=${encodeURIComponent(JSON.stringify(body))}; Path=/api/listings/invitations; HttpOnly; SameSite=Lax`,
          },
        });
      }
    } else if (
      path === '/api/listings/invitations' &&
      route.request().method() === 'GET'
    ) {
      invitationLookups.push(route.request().url());
      const cookie = (await route.request().allHeaders()).cookie ?? '';
      if (owned && signedIn && ownedBy === accountId) {
        await route.fulfill({
          json: { profileId: listingId, state: 'owned', expiresAt: null },
        });
      } else if (owned || options.otherOwner) {
        await route.fulfill({
          status: 409,
          json: {
            code: 'already_claimed',
            error: 'This business is already managed by another account.',
          },
        });
      } else if (
        !cookie.includes(`${invitationCookie}=`) ||
        options.invitationError
      ) {
        await route.fulfill({
          status: 410,
          json: {
            code: 'invalid_invitation',
            error:
              'This invitation has expired, was replaced or used, or no longer matches the business contact.',
          },
        });
      } else {
        await route.fulfill({
          json: {
            profileId: listingId,
            state: 'available',
            expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
          },
        });
      }
    } else if (path === '/api/listings/invitations') {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      invitationAcceptances.push(body);
      if (switchOnAccept) {
        switchOnAccept = false;
        accountId = 'deliberately-chosen-other-account';
        currentAccountEmail = 'other@personal.test';
      }
      if (
        body.expectedOwnerId !== accountId ||
        body.expectedOwnerEmail !== currentAccountEmail
      ) {
        await route.fulfill({
          status: 409,
          json: {
            code: 'account_changed',
            error:
              'Your sign-in changed. Reload and confirm the account you want to use.',
          },
        });
      } else if (
        !signedIn ||
        body.action !== 'accept' ||
        body.profileId !== listingId
      ) {
        await route.fulfill({
          status: 401,
          json: {
            error: 'Sign in with your chosen Pana account before confirming.',
          },
        });
      } else if (owned || options.otherOwner) {
        await route.fulfill({
          status: 409,
          json: {
            code: 'already_claimed',
            error: 'This business is already managed by another account.',
          },
        });
      } else {
        owned = true;
        ownedBy = accountId;
        await route.fulfill({
          json: {
            success: true,
            profileId: options.invitationResponseId ?? listingId,
            reviewPath: 'https://untrusted-redirect.test',
          },
          headers: {
            'Set-Cookie': `${invitationCookie}=; Path=/api/listings/invitations; HttpOnly; SameSite=Lax; Max-Age=0`,
          },
        });
      }
    } else if (path === '/api/profile/switch') {
      if (route.request().method() === 'POST') {
        switches.push(route.request().postData() ?? '');
      }
      await route.fulfill({
        json: {
          data: [
            ...(!options.newAccount
              ? [
                  {
                    id: 'personal-id',
                    name: 'Ana Person',
                    email: accountEmail,
                    isPersonal: true,
                    active: true,
                    role: 'owner',
                  },
                  {
                    id: 'second-business',
                    name: 'Other Managed Business',
                    isPersonal: false,
                    active: true,
                    role: 'owner',
                  },
                ]
              : []),
            ...(owned
              ? [
                  {
                    id: listingId,
                    name: 'Ana Bakery',
                    email: businessEmail,
                    isPersonal: false,
                    active: true,
                    role: 'owner',
                  },
                ]
              : []),
          ],
          activeProfileId: options.newAccount ? null : 'second-business',
          pendingInvitations: [],
        },
      });
    } else if (path === `/api/listings/${listingId}/claim`) {
      if (route.request().method() === 'POST') {
        claims.push(route.request().url());
        await route.fulfill({
          json: { success: true, sentTo: 'h••••@bakery.test' },
        });
      } else {
        if (options.invitationPreviewFailure) {
          await route.fulfill({
            status: 503,
            json: {
              error:
                'Could not load this business. Check again before confirming ownership.',
            },
          });
          return;
        }
        await route.fulfill({
          json: {
            profileId: listingId,
            name: profile.name,
            summary: 'Fresh bread and pastries',
            imageUrl: 'https://files.test.invalid/old-logo.png',
            publicPath: `/listings/${listingId}`,
            locationLabel: 'Location not added yet',
            missingLocation: !normalizeUsZip(profile.addressPostalCode),
            canManage: signedIn && owned && accountId === 'review-account',
            claimable: !owned && !options.otherOwner,
            published:
              !options.unpublished && options.refreshState !== 'paused',
            reviewPaused: options.refreshState === 'paused',
          },
        });
      }
    } else if (path.startsWith('/api/listings/') && path.endsWith('/claim')) {
      await route.fulfill({
        status: 404,
        json: { error: 'That public business listing could not be found.' },
      });
    } else if (path === '/api/listings/claim/verify') {
      verifications.push(
        route.request().postDataJSON() as Record<string, unknown>
      );
      if (accountId !== 'review-account') {
        await route.fulfill({
          status: 403,
          json: {
            code: 'wrong_account',
            error:
              'This link was issued to a different account. Sign in with the account that requested it.',
          },
        });
      } else if (options.verification || used) {
        await route.fulfill({
          status: 400,
          json: {
            code: 'invalid_token',
            error:
              'This link has expired or already been used. Request a new one from the listing.',
          },
        });
      } else {
        used = true;
        owned = true;
        ownedBy = accountId;
        await route.fulfill({
          json: {
            success: true,
            profileId: listingId,
            businessName: 'Ana Bakery',
            reviewPath,
          },
        });
      }
    } else if (path === '/api/getProfile') {
      reads.push(route.request().url());
      const requested = url.searchParams.get('listingId');
      if (requested !== listingId || !owned || options.forbiddenRead) {
        await route.fulfill({
          status: 403,
          json: {
            success: false,
            error: 'You do not manage that business listing.',
          },
        });
      } else {
        await route.fulfill({
          json: {
            success: true,
            data: options.wrongProfileRead
              ? {
                  ...profile,
                  id: 'second-business',
                  name: 'Other Managed Business',
                  email: 'private-other@test.invalid',
                }
              : profile,
          },
        });
      }
    } else if (path.startsWith('/api/profile/save')) {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      writes.push({ path, listingId: url.searchParams.get('listingId'), body });
      if (path === '/api/profile/saveDesc' && options.descriptionFailure) {
        await route.fulfill({
          status: 503,
          json: {
            success: false,
            error: 'Description storage is temporarily unavailable.',
          },
        });
        return;
      }
      if (path === '/api/profile/saveAddress' && options.addressFailure) {
        await route.fulfill({
          status: 503,
          json: {
            success: false,
            error: 'ZIP location lookup is temporarily unavailable.',
            field: 'zipcode',
            step: 'address',
          },
        });
        return;
      }
      if (path === '/api/profile/saveDesc') {
        if ('name' in body) profile.name = body.name;
        const descriptions = {
          ...(profile.descriptions as Record<string, unknown>),
        };
        for (const [field, key] of [
          ['five_words', 'fiveWords'],
          ['details', 'details'],
          ['background', 'background'],
          ['tags', 'tags'],
        ]) {
          if (field in body) descriptions[key] = body[field];
        }
        profile.descriptions = descriptions;
      } else if (path === '/api/profile/saveContact') {
        if ('email' in body) profile.email = body.email;
        if ('phone_number' in body) profile.phoneNumber = body.phone_number;
      } else if (path === '/api/profile/saveCategories') {
        profile.categories = {
          ...(profile.categories as Record<string, unknown>),
          ...(body.categories as Record<string, unknown>),
        };
      } else if (path === '/api/profile/saveSocial') {
        profile.socials = {
          ...(profile.socials as Record<string, unknown>),
          ...(body.socials as Record<string, unknown>),
        };
      } else if (path === '/api/profile/saveAddress') {
        const address = body.primary_address as
          Record<string, unknown> | undefined;
        const mode = isListingLocationMode(body.location_mode)
          ? body.location_mode
          : null;
        if (mode === 'storefront') {
          const issue = publicVisitingAddressIssue({
            street1:
              address?.street1 ??
              (profile.onlineOnly ? null : profile.addressLine1),
            city:
              address?.city ??
              (profile.onlineOnly ? null : profile.addressLocality),
            state:
              address?.state ??
              (profile.onlineOnly ? null : profile.addressRegion),
          });
          if (issue) {
            await route.fulfill({
              status: 400,
              json: {
                success: false,
                error: issue.message,
                field: issue.field,
                step: 'address',
              },
            });
            return;
          }
        }
        const zip = normalizeUsZip(
          address && 'zipcode' in address
            ? address.zipcode
            : profile.addressPostalCode
        );
        const online = mode
          ? mode === 'online'
          : 'online_only' in body
            ? body.online_only
            : profile.onlineOnly;
        const scoped = url.searchParams.has('listingId');
        const stored = readOnlineZipArea(
          profile.geo,
          zip,
          profile.addressCountry
        );
        if (
          (scoped || online === true) &&
          (!zip || !zipAreas[zip] || (!stored && zipLookupUnavailable))
        ) {
          await route.fulfill({
            status: zip && zipAreas[zip] && zipLookupUnavailable ? 503 : 400,
            json: {
              success: false,
              error: !zip
                ? US_ZIP_REQUIRED_MESSAGE
                : zipLookupUnavailable && zipAreas[zip]
                  ? 'ZIP location lookup is temporarily unavailable. Please try again.'
                  : 'We could not recognize that US ZIP. Check the code and try again.',
              field: 'zipcode',
              step: 'address',
            },
          });
          return;
        }
        if (mode === 'storefront' && profile.onlineOnly) {
          for (const column of [
            'addressName',
            'addressLine2',
            'addressLine3',
            'addressHours',
            'addressGooglePlaceId',
            'addressLat',
            'addressLng',
            'geo',
          ]) {
            profile[column] = null;
          }
        }
        if (address && 'zipcode' in address) profile.addressPostalCode = zip;
        for (const [field, column] of [
          ['street1', 'addressLine1'],
          ['street2', 'addressLine2'],
          ['city', 'addressLocality'],
          ['state', 'addressRegion'],
          ['hours', 'addressHours'],
          ['lat', 'addressLat'],
          ['lng', 'addressLng'],
          ['googlePlaceId', 'addressGooglePlaceId'],
        ]) {
          if (address && field in address)
            profile[column] = address[field] || null;
        }
        if (address && 'lat' in address && 'lng' in address) profile.geo = null;
        if ('counties' in body) profile.counties = body.counties;
        if (mode || 'online_only' in body) profile.onlineOnly = online;
        if (profile.onlineOnly === true || mode === 'mobile') {
          for (const column of [
            'addressName',
            'addressLine1',
            'addressLine2',
            'addressLine3',
            'addressHours',
            'addressGooglePlaceId',
            'addressLat',
            'addressLng',
          ]) {
            profile[column] = null;
          }
          profile.addressLocality =
            online === true && zip ? zipAreas[zip]?.city : null;
          profile.addressRegion =
            online === true && zip ? zipAreas[zip]?.region : null;
          profile.geo = null;
        }
        if (zip && zipAreas[zip])
          profile.geo = withOnlineZipArea(profile.geo, zipAreas[zip]);
      }
      await route.fulfill({ json: { success: true } });
    } else if (path === '/api/profile/upload') {
      writes.push({
        path,
        listingId: url.searchParams.get('listingId'),
        body: { uploaded: true },
      });
      if (options.uploadFailure) {
        await route.fulfill({
          status: 503,
          json: {
            success: false,
            error: 'Photo storage is temporarily unavailable.',
          },
        });
        return;
      }
      const multipart = route.request().postData() ?? '';
      const images = { ...(profile.images as Record<string, unknown>) };
      for (const field of ['primary', 'gallery1', 'gallery2', 'gallery3']) {
        if (new RegExp(`name="${field}"; filename="[^"]+"`).test(multipart)) {
          const url = `https://files.test.invalid/${field === 'primary' ? 'new-logo' : `new-${field}`}.png`;
          images[`${field}CDN`] = url;
          if (field === 'primary') profile.primaryImageCdn = url;
        }
      }
      profile.images = images;
      await route.fulfill({
        json: {
          success: true,
          data: { id: listingId, primaryImageCdn: profile.primaryImageCdn },
        },
      });
    } else {
      await route.fulfill({
        status: 404,
        json: { error: `No isolated fixture for ${path}` },
      });
    }
  });
  return {
    claims,
    signIns,
    verifications,
    reads,
    writes,
    switches,
    profile,
    invitationContexts,
    invitationLookups,
    invitationAcceptances,
    reviewConfirmations,
    reminderControls,
    reminderStops,
    signIn() {
      signedIn = true;
      accountId = 'review-account';
      currentAccountEmail = accountEmail;
    },
    restoreReviewStatus() {
      reviewStateFailure = false;
    },
    restoreZipLookup() {
      zipLookupUnavailable = false;
    },
  };
}

function expectListingReads(reads: string[]) {
  // Shared header widgets may also read their ordinary active profile.
  const scoped = reads
    .map((url) => new URL(url).searchParams.get('listingId'))
    .filter((id) => id !== null);
  expect(scoped.length).toBeGreaterThan(0);
  expect(scoped.every((id) => id === listingId)).toBe(true);
}

async function expectWizard(page: Page, position: number, name = 'Ana Bakery') {
  const label = wizardSteps[position - 1][1];
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(
    page.getByText(`Step ${position} of 6: ${label}`, { exact: true })
  ).toBeVisible();
  const navigation = page.getByRole('navigation', {
    name: 'Listing review',
    exact: true,
  });
  await expect(navigation.getByRole('link')).toHaveCount(6);
  await expect(
    navigation.getByRole('link', { name: `${position}. ${label}`, exact: true })
  ).toHaveAttribute('aria-current', 'step');
  await expect(
    page.getByRole('link', { name: 'Review location first', exact: true })
  ).toHaveCount(0);
  await expect(
    page.getByRole('progressbar', {
      name: 'Listing review position',
      exact: true,
    })
  ).toHaveAttribute('value', String(position));
}

async function confirmReview(page: Page) {
  await expect(
    page.getByRole('heading', {
      name: 'Confirm your listing information',
      exact: true,
    })
  ).toBeVisible();
  await page
    .getByRole('checkbox', { name: /I reviewed this business/ })
    .check();
  await page
    .getByRole('button', { name: 'Confirm business information', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Your review is complete', exact: true })
  ).toBeVisible();
}

async function expectReviewFooter(page: Page) {
  const form = page.locator('main form');
  const submit = form.locator('button[type="submit"]');
  await expect(submit).toHaveCount(1);
  const footer = submit.locator('..');
  const back = footer.getByRole('link');
  await expect(back).toHaveCount(1);
  expect(
    await submit.evaluate((button) => {
      const footer = button.parentElement;
      const form = button.closest('form');
      if (!footer || !form) return false;
      const fields = Array.from(
        form.querySelectorAll<HTMLElement>(
          'input:not([type="hidden"]):not([aria-hidden="true"]), textarea, button[role="checkbox"], button[role="radio"]'
        )
      ).filter((field) => field.getClientRects().length > 0);
      return (
        fields.length > 0 &&
        form.lastElementChild === footer &&
        getComputedStyle(footer).position === 'static' &&
        getComputedStyle(footer).order === '0' &&
        fields.every(
          (field) =>
            Boolean(
              field.compareDocumentPosition(footer) &
              Node.DOCUMENT_POSITION_FOLLOWING
            ) &&
            field.getBoundingClientRect().bottom <=
              footer.getBoundingClientRect().top
        )
      );
    })
  ).toBe(true);
  const lastField = form
    .locator(
      'input:not([type="hidden"]):not([aria-hidden="true"]):visible, textarea:visible, button[role="checkbox"]:visible, button[role="radio"]:visible'
    )
    .last();
  await lastField.focus();
  await page.keyboard.press('Tab');
  await expect(back).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(submit).toBeFocused();
  await expect(submit).toBeInViewport();
  expect(
    await submit.evaluate((button) => {
      const rect = button.getBoundingClientRect();
      return button.contains(
        document.elementFromPoint(
          rect.x + rect.width / 2,
          rect.y + rect.height / 2
        )
      );
    })
  ).toBe(true);
}

for (const viewport of [
  { label: 'desktop', width: 1440, height: 900 },
  { label: 'mobile', width: 390, height: 844 },
]) {
  for (const headerKind of ['regular', 'focused']) {
    for (const flow of [
      {
        label: 'listing',
        path: entryPath,
        signInLabel: 'Sign in to review and claim',
        callback: entryPath,
      },
      {
        label: 'invitation',
        path: invitationPath,
        signInLabel: 'Sign in or create an account',
        callback: invitationReturn,
      },
    ]) {
      test(`the ${headerKind} ${viewport.label} header keeps the exact ${flow.label} callback through both account-entry links and its menu`, async ({
        page,
      }) => {
        await page.setViewportSize(viewport);
        const fixture = await fixtures(page);
        await page.goto(flow.path);
        await page
          .getByRole('link', { name: flow.signInLabel, exact: true })
          .click();
        await expect(
          page.getByRole('heading', {
            name: 'Create an account or sign in',
            exact: true,
          })
        ).toBeVisible();
        const header =
          headerKind === 'regular'
            ? page.locator('header').first()
            : page.locator('.auth-page-header header');
        await expect(header).toBeVisible();
        const entries = header.getByRole('navigation', {
          name: 'Create account or sign in',
          exact: true,
        });
        const expectReturn = async () => {
          await expect
            .poll(() => new URL(page.url()).searchParams.get('callbackUrl'), {
              timeout: 5000,
            })
            .toBe(flow.callback);
          const url = new URL(page.url());
          expect(url.pathname).toBe('/signin');
          expect(url.hash).toBe('#signin-card');
          expect([...url.searchParams.keys()]).toEqual(['callbackUrl']);
          expect(url.href).not.toContain(invitationToken);
        };

        for (const name of ['Create account', 'Sign in']) {
          await page.evaluate(() => window.scrollTo(0, 0));
          const link = entries.getByRole('link', { name, exact: true });
          await expect(link).toBeVisible();
          await Promise.all([
            page.waitForURL(
              (url) =>
                url.hash === '#signin-card' ||
                !url.searchParams.has('callbackUrl')
            ),
            link.click(),
          ]);
          await expectReturn();
        }

        for (const name of ['Create account', 'Log in']) {
          await page.evaluate(() => window.scrollTo(0, 0));
          await header
            .getByRole('button', { name: 'Menu', exact: true })
            .click();
          const menu = page.getByRole('dialog', { name: 'Menu', exact: true });
          await menu.getByRole('link', { name, exact: true }).click();
          await expect(menu).not.toBeVisible();
          await expectReturn();
        }
        expect(fixture.signIns).toHaveLength(0);
        expect(fixture.claims).toHaveLength(0);
        expect(fixture.verifications).toHaveLength(0);
        expect(fixture.invitationAcceptances).toHaveLength(0);
      });
    }
  }
}

test('anonymous entry, Pana sign-in, explicit verification and all prefilled review steps stay on the exact business', async ({
  page,
}) => {
  const fixture = await fixtures(page, { newAccount: true, zip: null });
  await page.goto(entryPath);
  await expect(
    page.getByRole('heading', { name: 'Review and claim your listing' })
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Ana Bakery', exact: true })
  ).toBeVisible();
  await expect(
    page.getByText('Fresh bread and pastries', { exact: true })
  ).toBeVisible();
  await expect(page.getByText(businessEmail, { exact: true })).toHaveCount(0);
  await expect(
    page.getByText('private-business-phone', { exact: true })
  ).toHaveCount(0);
  await expect(
    page.getByText('pending-private@personal.test', { exact: true })
  ).toHaveCount(0);
  const signIn = page.getByRole('link', {
    name: 'Sign in to review and claim',
  });
  expect(
    new URL(
      (await signIn.getAttribute('href')) ?? '',
      'http://fixture.test'
    ).searchParams.get('callbackUrl')
  ).toBe(entryPath);
  expect(fixture.claims).toHaveLength(0);
  await signIn.click();
  const emailOption = page.getByRole('button', {
    name: 'Continue with email',
    exact: true,
  });
  await expect(
    page.getByRole('heading', {
      name: 'Create an account or sign in',
      exact: true,
    })
  ).toBeVisible();
  if (await emailOption.isVisible()) await emailOption.click();
  await page.getByPlaceholder('your@email.com').fill(accountEmail);
  await page
    .getByRole('button', { name: 'Email me a link', exact: true })
    .click();
  await expect.poll(() => fixture.signIns.length).toBe(1);
  expect(fixture.signIns[0].email).toBe(accountEmail);
  const callback = new URL(String(fixture.signIns[0].callbackURL));
  expect(`${callback.pathname}${callback.search}`).toBe(entryPath);
  fixture.signIn();
  await page.goto(`${callback.pathname}${callback.search}`);
  await expect(
    page.getByRole('button', { name: 'Send ownership verification email' })
  ).toBeVisible();
  expect(fixture.claims).toHaveLength(0);
  expect(fixture.verifications).toHaveLength(0);
  expect(page.url()).not.toContain('/welcome');
  await page
    .getByRole('button', { name: 'Send ownership verification email' })
    .click();
  await expect(page.getByText('Check the business inbox')).toBeVisible();
  expect(fixture.claims).toHaveLength(1);
  await expect(page.getByText(businessEmail, { exact: true })).toHaveCount(0);

  await page.goto(verificationPath);
  const review = page.getByRole('link', {
    name: 'Review your listing',
    exact: true,
  });
  await expect(review).toHaveAttribute('href', reviewPath);
  expect(fixture.verifications).toEqual([{ token: 'claim-token' }]);
  await review.click();
  await expectWizard(page, 1);
  await expect(page).toHaveURL(
    new RegExp(`/account/profile/address\\?listingId=${listingId}$`)
  );
  await page.screenshot({
    path: test.info().outputPath('listing-review-desktop.png'),
    fullPage: true,
  });
  await expect(
    page.getByRole('radio', {
      name: 'Keep current location details for now',
      exact: true,
    })
  ).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Continue', exact: true })
  ).toBeVisible();
  await page
    .getByRole('radio', {
      name: 'Public visiting address',
      exact: true,
    })
    .click();
  await page
    .getByRole('textbox', { name: 'ZIP code', exact: true })
    .fill('33138');
  await page
    .getByRole('textbox', { name: 'Street address', exact: true })
    .fill('123 Synthetic Visiting Street');
  await page.getByRole('textbox', { name: 'City', exact: true }).fill('Miami');
  await page.getByRole('textbox', { name: 'State', exact: true }).fill('FL');
  await page
    .getByRole('button', { name: 'Save and continue', exact: true })
    .click();
  await expect(page).toHaveURL(
    new RegExp(`/account/profile/desc\\?listingId=${listingId}$`)
  );
  await expectWizard(page, 2);
  await expect(
    page.getByLabel('Short description', { exact: true })
  ).toHaveValue('Fresh bread and pastries');
  await expect(
    page.getByLabel('About this business', { exact: true })
  ).toHaveValue('Our existing description');
  await expect(page.getByLabel('Background', { exact: true })).toHaveValue(
    'Our existing background'
  );
  await page
    .getByLabel('About this business', { exact: true })
    .fill('Our refreshed bakery description');
  await page
    .getByRole('button', { name: 'Save and continue', exact: true })
    .click();
  await expect(
    page.getByRole('checkbox', { name: 'Food', exact: true })
  ).toBeChecked();
  await expectWizard(page, 3);
  await page.getByRole('checkbox', { name: 'Services', exact: true }).check();
  await page
    .getByRole('button', { name: 'Save and continue', exact: true })
    .click();
  await expect(
    page.getByLabel('Listing contact email', { exact: true })
  ).toHaveValue(businessEmail);
  await expectWizard(page, 4);
  await expect(page.getByLabel('Phone Number', { exact: true })).toHaveValue(
    'private-business-phone'
  );
  await expect(page.getByText('Pronouns:', { exact: true })).toHaveCount(0);
  await page
    .getByLabel('Listing contact email', { exact: true })
    .fill('contact@new-bakery.test');
  await page
    .getByRole('button', { name: 'Save and continue', exact: true })
    .click();
  await expect(page.getByLabel('Instagram', { exact: true })).toHaveValue(
    'anabakery'
  );
  await expectWizard(page, 5);
  await page
    .getByLabel('Website', { exact: true })
    .fill('https://new-bakery.test');
  await page
    .getByRole('button', { name: 'Save and continue', exact: true })
    .click();
  await expect(
    page.getByRole('img', { name: 'Primary', exact: true })
  ).toHaveAttribute('src', 'https://files.test.invalid/old-logo.png');
  await expectWizard(page, 6);
  await page
    .locator('#images_primary')
    .setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: image });
  await page
    .getByRole('button', { name: 'Save and continue', exact: true })
    .click();
  expect(fixture.reviewConfirmations).toHaveLength(0);
  expect(fixture.profile.lastReviewedAt).toBeNull();
  await expect(
    page.getByRole('navigation', { name: 'Listing review', exact: true })
  ).toBeVisible();
  await confirmReview(page);
  await expect(
    page.getByRole('heading', { name: 'Your review is complete', exact: true })
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'View updated listing', exact: true })
  ).toHaveAttribute('href', `/listings/${listingId}`);
  await expect(
    page.getByRole('link', { name: 'Manage this business', exact: true })
  ).toHaveAttribute('href', reviewPath);
  expect(fixture.writes.map((write) => write.path)).toEqual([
    '/api/profile/saveAddress',
    '/api/profile/saveDesc',
    '/api/profile/saveCategories',
    '/api/profile/saveContact',
    '/api/profile/saveSocial',
    '/api/profile/upload',
  ]);
  expect(fixture.writes.every((write) => write.listingId === listingId)).toBe(
    true
  );
  expectListingReads(fixture.reads);
  expect(fixture.writes[0].body).toMatchObject({
    primary_address: { zipcode: '33138' },
  });
  expect(fixture.writes[0].body.location_mode).toBe('storefront');
  expect(fixture.writes[3].body).not.toHaveProperty('pronouns');
  expect(fixture.switches).toHaveLength(0);
});

test('an existing owner reviews the business directly while a different managed identity remains active', async ({
  page,
}) => {
  const fixture = await fixtures(page, { signedIn: true, owned: true });
  await page.goto(entryPath);
  await expect(
    page.getByRole('link', { name: 'Review your listing', exact: true })
  ).toHaveAttribute('href', reviewPath);
  await expect(
    page.getByRole('button', { name: 'Send ownership verification email' })
  ).toHaveCount(0);
  await page
    .getByRole('link', { name: 'Review your listing', exact: true })
    .click();
  await page.getByRole('link', { name: '2. Description', exact: true }).click();
  await expect(page.getByLabel('Business name', { exact: true })).toHaveValue(
    'Ana Bakery'
  );
  await page
    .getByLabel('About this business', { exact: true })
    .fill('Owner refreshed description');
  await page
    .getByRole('button', { name: 'Save and continue', exact: true })
    .click();
  await expect(page).toHaveURL(
    new RegExp(`/account/profile/categories\\?listingId=${listingId}$`)
  );
  expect(fixture.claims).toHaveLength(0);
  expect(fixture.verifications).toHaveLength(0);
  expect(fixture.switches).toHaveLength(0);
  expect(fixture.writes[0].listingId).toBe(listingId);
});

test('untouched descriptions, categories and private contact stay unchanged and public link updates are partial', async ({
  page,
}) => {
  const fixture = await fixtures(page, { signedIn: true, owned: true });
  fixture.profile.email = 'Hello@Bakery.TEST';
  fixture.profile.descriptions = {
    fiveWords: 'Fresh bread and pastries',
    details: 'Existing details',
    background: null,
  };
  fixture.profile.socials = {
    website: null,
    instagram: 'anabakery',
    imported_link: 'preserve-me',
  };
  await page.goto(`/account/profile/desc?listingId=${listingId}`);
  await expect(
    page.getByLabel('About this business', { exact: true })
  ).toHaveValue('Existing details');
  await page
    .getByRole('button', { name: 'Save and continue', exact: true })
    .click();
  await expect(
    page.getByRole('checkbox', { name: 'Food', exact: true })
  ).toBeChecked();
  await page
    .getByRole('button', { name: 'Save and continue', exact: true })
    .click();
  await expect(
    page.getByLabel('Listing contact email', { exact: true })
  ).toHaveValue('Hello@Bakery.TEST');
  await page
    .getByRole('button', { name: 'Save and continue', exact: true })
    .click();
  await expect(page.getByLabel('Instagram', { exact: true })).toHaveValue(
    'anabakery'
  );
  expect(fixture.writes).toHaveLength(0);
  await page
    .getByLabel('Website', { exact: true })
    .fill('https://new-bakery.test');
  await page
    .getByRole('button', { name: 'Save and continue', exact: true })
    .click();
  await expect(
    page.getByRole('button', {
      name: 'Continue to confirmation',
      exact: true,
    })
  ).toBeVisible();
  expect(fixture.writes).toHaveLength(1);
  expect(fixture.writes[0].body).toEqual({
    socials: { website: 'https://new-bakery.test' },
  });
  expect(fixture.profile.email).toBe('Hello@Bakery.TEST');
  expect(fixture.profile.descriptions).toEqual({
    fiveWords: 'Fresh bread and pastries',
    details: 'Existing details',
    background: null,
  });
  expect(fixture.profile.socials).toEqual({
    website: 'https://new-bakery.test',
    instagram: 'anabakery',
    imported_link: 'preserve-me',
  });
});

for (const [mode, label] of [
  ['storefront', 'Public visiting address'],
  ['online', 'Online business, without a public storefront'],
  ['mobile', 'Mobile or by appointment, without a public address'],
] as const) {
  test(`Location requires a recognized ZIP for ${mode}, preserves privacy and accepts leading-zero ZIP+4`, async ({
    page,
  }) => {
    const fixture = await fixtures(page, {
      signedIn: true,
      owned: true,
      hasAddress: true,
      zip: null,
    });
    const before = structuredClone(fixture.profile);
    await page.goto(locationPath);
    await expect(
      page.getByRole('radio', {
        name: 'Keep current location details for now',
        exact: true,
      })
    ).toHaveCount(0);
    await expect(page.locator('#zipcode')).toHaveCount(0);
    await page.getByRole('radio', { name: label, exact: true }).click();
    const zip = page.getByRole('textbox', {
      name:
        mode === 'online' || mode === 'mobile'
          ? 'Business base ZIP code'
          : 'ZIP code',
      exact: true,
    });
    const next = page.getByRole('button', {
      name:
        mode === 'storefront' ? 'Save and continue' : 'Save ZIP and continue',
      exact: true,
    });
    await expect(zip).toBeVisible();
    await expect(zip).toHaveAttribute('required', '');
    await expect(zip).toHaveAttribute('aria-describedby', 'base-zip-note');
    if (mode !== 'storefront') {
      await expect(
        page.getByLabel('Street address', { exact: true })
      ).toBeHidden();
      await expect(page.getByLabel('Latitude', { exact: true })).toBeHidden();
    } else {
      await expect(
        page.getByRole('textbox', { name: 'Street address', exact: true })
      ).toHaveAttribute('required', '');
    }
    for (const invalid of ['', 'bad', '1234', '331380']) {
      await zip.fill(invalid);
      await next.click();
      await expect(page.locator('#zipcode-error')).toHaveText(
        US_ZIP_REQUIRED_MESSAGE
      );
      await expect(zip).toBeFocused();
      await expect(zip).toHaveAttribute('aria-invalid', 'true');
      expect(fixture.writes).toHaveLength(0);
    }
    await zip.fill('00000');
    await next.click();
    await expect(page.locator('#address-save-error')).toContainText(
      'could not recognize that US ZIP'
    );
    await expect(zip).toHaveAttribute('aria-invalid', 'true');
    expect(fixture.profile).toEqual(before);
    await zip.fill('00501-1234');
    await next.click();
    await expectWizard(page, 2);
    expect(fixture.profile.addressPostalCode).toBe('00501');
    expect(fixture.profile.onlineOnly).toBe(mode === 'online');
    expect(fixture.profile.counties).toEqual(before.counties);
    expect(fixture.profile.addressLine1).toBe(
      mode === 'storefront' ? before.addressLine1 : null
    );
    expect(fixture.profile.addressLat).toBe(
      mode === 'online' || mode === 'mobile' ? null : before.addressLat
    );
    expect(fixture.reviewConfirmations).toHaveLength(0);
    expect(fixture.switches).toHaveLength(0);
    if (mode !== 'storefront') {
      expect(fixture.writes.at(-1)?.body).toEqual({
        location_mode: mode,
        primary_address: { zipcode: '00501' },
      });
    }
  });
}

for (const online of [false, true]) {
  test(`keeping a verified ZIP is a no-op and preserves the online choice (${online})`, async ({
    page,
  }) => {
    const fixture = await fixtures(page, { signedIn: true, owned: true });
    fixture.profile.onlineOnly = online;
    const before = structuredClone(fixture.profile);
    await page.goto(locationPath);
    await page
      .getByRole('radio', {
        name: 'Keep current location details for now',
        exact: true,
      })
      .click();
    await expect(
      page.getByText('Keep saved ZIP 33138', { exact: false })
    ).toBeVisible();
    await expect(page.locator('#zipcode')).toHaveCount(0);
    await expect(
      page.getByLabel('Street address', { exact: true })
    ).toBeHidden();
    await page
      .getByRole('button', {
        name: 'Keep location and continue',
        exact: true,
      })
      .click();
    await expectWizard(page, 2);
    expect(fixture.writes).toHaveLength(0);
    expect(fixture.profile).toEqual(before);
  });
}

test('public visiting entry requires street, city, state and ZIP but never requires an exact point', async ({
  page,
}) => {
  const fixture = await fixtures(page, {
    signedIn: true,
    owned: true,
    zip: null,
  });
  const before = structuredClone(fixture.profile);
  await page.goto(locationPath);
  await page
    .getByRole('radio', { name: 'Public visiting address', exact: true })
    .click();
  for (const [field, label, value] of [
    ['street1', 'Street address', '123 Synthetic Visiting Street'],
    ['city', 'City', 'Miami'],
    ['state', 'State', 'FL'],
  ] as const) {
    const input = page.getByRole('textbox', { name: label, exact: true });
    await expect(input).toHaveAttribute('required', '');
    await input.fill(' \t ');
    await page
      .getByRole('button', { name: 'Save and continue', exact: true })
      .click();
    await expect(page.locator(`#${field}-error`)).toBeVisible();
    await expect(input).toBeFocused();
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(input).toHaveAttribute('aria-describedby', `${field}-error`);
    expect(fixture.writes).toHaveLength(0);
    await input.fill(value);
    await expect(page.locator(`#${field}-error`)).toHaveCount(0);
  }
  await expect(
    page.getByLabel('Latitude', { exact: true })
  ).not.toHaveAttribute('required');
  await expect(
    page.getByLabel('Longitude', { exact: true })
  ).not.toHaveAttribute('required');
  await page
    .getByRole('button', { name: 'Save and continue', exact: true })
    .click();
  await expect(page.locator('#zipcode-error')).toHaveText(
    US_ZIP_REQUIRED_MESSAGE
  );
  expect(fixture.profile).toEqual(before);
  await page.locator('#zipcode').fill('33138');
  await page
    .getByRole('button', { name: 'Save and continue', exact: true })
    .click();
  await expectWizard(page, 2);
  expect(fixture.writes[0].body).toEqual({
    location_mode: 'storefront',
    primary_address: {
      street1: '123 Synthetic Visiting Street',
      city: 'Miami',
      state: 'FL',
      zipcode: '33138',
    },
  });
  expect(fixture.profile.addressLat).toBeNull();
  expect(fixture.profile.addressLng).toBeNull();
  expect(fixture.reviewConfirmations).toHaveLength(0);
});

for (const mode of ['online', 'mobile'] as const) {
  test(`switching to ${mode} before saving never submits hidden visiting fields or changes the business early`, async ({
    page,
  }) => {
    const fixture = await fixtures(page, {
      signedIn: true,
      owned: true,
      hasAddress: true,
      zip: null,
    });
    const before = structuredClone(fixture.profile);
    await page.goto(locationPath);
    await page
      .getByRole('radio', { name: 'Public visiting address', exact: true })
      .click();
    await page
      .getByRole('textbox', { name: 'Street address', exact: true })
      .fill('An unsaved private street');
    await page.getByLabel('Latitude', { exact: true }).fill('44.5');
    await page.getByLabel('Longitude', { exact: true }).fill('-90.5');
    await page.locator('#zipcode').fill('00501-1234');
    await page
      .getByRole('radio', {
        name:
          mode === 'online'
            ? 'Online business, without a public storefront'
            : 'Mobile or by appointment, without a public address',
        exact: true,
      })
      .click();
    await expect(
      page.getByLabel('Street address', { exact: true })
    ).toBeHidden();
    await expect(
      page.getByLabel('Street address', { exact: true })
    ).toBeDisabled();
    await expect(page.getByLabel('Latitude', { exact: true })).toBeHidden();
    await expect(page.getByLabel('City', { exact: true })).toBeHidden();
    await expect(page.locator('#zipcode')).toHaveValue('00501-1234');
    await expect(
      page.locator('#address_form').getByRole('textbox')
    ).toHaveCount(1);
    const submitted = await page
      .locator('#address_form')
      .evaluate((element) =>
        Object.fromEntries(new FormData(element as HTMLFormElement))
      );
    for (const field of [
      'street1',
      'street2',
      'city',
      'state',
      'hours',
      'lat',
      'lng',
      'county_miamidade',
    ]) {
      expect(submitted).not.toHaveProperty(field);
    }
    expect(fixture.profile).toEqual(before);
    expect(fixture.writes).toHaveLength(0);
    await page
      .getByRole('button', { name: 'Save ZIP and continue', exact: true })
      .click();
    await expectWizard(page, 2);
    expect(fixture.writes[0].body).toEqual({
      location_mode: mode,
      primary_address: { zipcode: '00501' },
    });
    expect(fixture.profile.addressLine1).toBeNull();
    expect(fixture.profile.addressLat).toBeNull();
    expect(fixture.profile.addressLng).toBeNull();
    expect(fixture.profile.onlineOnly).toBe(mode === 'online');
    expect(fixture.profile.counties).toEqual(before.counties);
    expect(fixture.reviewConfirmations).toHaveLength(0);
  });
}

test('choosing a public visiting address cannot restore legacy hidden online street data or an exact point', async ({
  page,
}) => {
  const fixture = await fixtures(page, {
    signedIn: true,
    owned: true,
    hasAddress: true,
  });
  Object.assign(fixture.profile, {
    onlineOnly: true,
    addressLine1: 'Old hidden home',
    addressLine2: 'Private apartment',
    addressHours: 'Private hours',
    addressGooglePlaceId: 'private-place',
  });
  const before = structuredClone(fixture.profile);
  await page.goto(locationPath);
  await page
    .getByRole('radio', { name: 'Public visiting address', exact: true })
    .click();
  for (const label of [
    'Street address',
    'Street 2',
    'Latitude',
    'Longitude',
    'Hours',
  ]) {
    await expect(
      page.getByRole('textbox', { name: label, exact: true })
    ).toHaveValue('');
  }
  expect(fixture.profile).toEqual(before);
  expect(fixture.writes).toHaveLength(0);
  await page
    .getByRole('textbox', { name: 'Street address', exact: true })
    .fill('123 Public Visiting Street');
  await page
    .getByRole('button', { name: 'Save and continue', exact: true })
    .click();
  await expectWizard(page, 2);
  expect(fixture.writes[0].body).toEqual({
    location_mode: 'storefront',
    primary_address: {
      street1: '123 Public Visiting Street',
      city: 'Miami',
      state: 'FL',
      zipcode: '33138',
    },
  });
  expect(fixture.profile.addressLine2).toBeNull();
  expect(fixture.profile.addressHours).toBeNull();
  expect(fixture.profile.addressGooglePlaceId).toBeNull();
  expect(fixture.profile.addressLat).toBeNull();
  expect(fixture.profile.addressLng).toBeNull();
  expect(fixture.profile.onlineOnly).toBe(false);
  expect(fixture.profile.counties).toEqual(before.counties);
});

test('public-address server field errors stay beside the field and focus it without losing edits', async ({
  page,
}) => {
  const fixture = await fixtures(page, {
    signedIn: true,
    owned: true,
    hasAddress: true,
  });
  let first = true;
  await page.route('**/api/profile/saveAddress?listingId=*', async (route) => {
    if (!first) return route.fallback();
    first = false;
    await route.fulfill({
      status: 400,
      json: {
        success: false,
        error: 'Check the city for the public visiting address.',
        field: 'city',
        step: 'address',
      },
    });
  });
  const before = structuredClone(fixture.profile);
  await page.goto(locationPath);
  await page
    .getByRole('radio', { name: 'Public visiting address', exact: true })
    .click();
  await page
    .getByRole('textbox', { name: 'Street address', exact: true })
    .fill('123 Updated Public Street');
  await page
    .getByRole('button', { name: 'Save and continue', exact: true })
    .click();
  await expect(page.locator('#address-save-error')).toHaveText(
    'Check the city for the public visiting address.'
  );
  const city = page.getByRole('textbox', { name: 'City', exact: true });
  await expect(city).toBeFocused();
  await expect(city).toHaveAttribute('aria-invalid', 'true');
  await expect(city).toHaveAttribute('aria-describedby', 'address-save-error');
  await expect(
    page.getByRole('textbox', { name: 'Street address', exact: true })
  ).toHaveValue('123 Updated Public Street');
  expect(fixture.profile).toEqual(before);
  await city.fill('');
  await city.fill('Miami');
  await expect(page.locator('#address-save-error')).toHaveCount(0);
  await page
    .getByRole('button', { name: 'Save and continue', exact: true })
    .click();
  await expectWizard(page, 2);
  expect(fixture.profile.addressLine1).toBe('123 Updated Public Street');
});

for (const [label, savedZip] of [
  ['missing', null],
  ['empty', ''],
  ['malformed', '12x45'],
  ['unrecognized', '00000'],
  ['not-yet-verified', '33138'],
] as const) {
  test(`a ${label} saved ZIP starts with an explicit location choice, no fields and no keep bypass`, async ({
    page,
  }) => {
    const fixture = await fixtures(page, {
      signedIn: true,
      owned: true,
      hasAddress: true,
      zip: savedZip,
      verifiedZip: false,
    });
    Object.assign(fixture.profile, {
      addressLine2: 'Suite 7',
      addressHours: 'By appointment',
      addressGooglePlaceId: 'synthetic-public-entrance',
      geo: { type: 'Point', coordinates: [-80.2, 25.8] },
      counties: { miami_dade: true, another_service_area: true },
    });
    const before = structuredClone(fixture.profile);
    await page.goto(locationPath);
    await expectWizard(page, 1);
    await expect(
      page.getByRole('radio', {
        name: 'Keep current location details for now',
        exact: true,
      })
    ).toHaveCount(0);
    await expect(
      page.locator('#address_form [role="radio"][aria-checked="true"]')
    ).toHaveCount(0);
    await expect(
      page.getByLabel('Street address', { exact: true })
    ).toBeHidden();
    await expect(page.getByLabel('Latitude', { exact: true })).toBeHidden();
    await expect(page.getByLabel('Miami-Dade', { exact: true })).toHaveCount(0);
    await expect(page.locator('#zipcode')).toHaveCount(0);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(page.locator('#mode-error')).toHaveText(
      'Choose how people can find this business.'
    );
    await expect(
      page.getByRole('radio', { name: 'Public visiting address', exact: true })
    ).toBeFocused();
    await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);
    await page
      .getByRole('radio', {
        name: 'Mobile or by appointment, without a public address',
        exact: true,
      })
      .click();
    await expect(page.locator('#mode-error')).toHaveCount(0);
    await expect(page.locator('#zipcode')).toHaveValue(savedZip ?? '');
    await expect(page.locator('#zipcode')).toHaveAttribute('required', '');
    expect(fixture.profile).toEqual(before);
    expect(fixture.writes).toHaveLength(0);
    expect(fixture.reviewConfirmations).toHaveLength(0);
    expect(fixture.switches).toHaveLength(0);
  });
}

test('changing a public visiting ZIP requires a save and never treats unrecognized edits as current details', async ({
  page,
}) => {
  const fixture = await fixtures(page, {
    signedIn: true,
    owned: true,
    hasAddress: true,
  });
  const before = structuredClone(fixture.profile);
  await page.goto(locationPath);
  await page
    .getByRole('radio', {
      name: 'Public visiting address',
      exact: true,
    })
    .click();
  const zip = page.locator('#zipcode');
  await zip.fill('00000');
  await expect(
    page.getByRole('button', {
      name: 'Keep location and continue',
      exact: true,
    })
  ).toHaveCount(0);
  await page
    .getByRole('button', { name: 'Save and continue', exact: true })
    .click();
  await expect(page.locator('#address-save-error')).toContainText(
    'could not recognize that US ZIP'
  );
  await expect(zip).toBeFocused();
  expect(fixture.profile).toEqual(before);
  await expect(
    page.getByRole('button', {
      name: 'Keep location and continue',
      exact: true,
    })
  ).toHaveCount(0);
  await zip.fill('00501-1234');
  await expect(page.locator('#address-save-error')).toHaveCount(0);
  await page
    .getByRole('button', { name: 'Save and continue', exact: true })
    .click();
  await expectWizard(page, 2);
  expect(fixture.writes.map((write) => write.body)).toEqual([
    {
      location_mode: 'storefront',
      primary_address: {
        street1: before.addressLine1,
        city: 'Miami',
        state: 'FL',
        zipcode: '00000',
      },
    },
    {
      location_mode: 'storefront',
      primary_address: {
        street1: before.addressLine1,
        city: 'Miami',
        state: 'FL',
        zipcode: '00501',
      },
    },
  ]);
  expect(fixture.profile).toEqual({
    ...before,
    addressPostalCode: '00501',
    geo: withOnlineZipArea(before.geo, zipAreas['00501']),
  });
  expect(fixture.reviewConfirmations).toHaveLength(0);
});

test('keyboard focus does not choose a location type and an explicit online choice submits only its base ZIP', async ({
  page,
}) => {
  const fixture = await fixtures(page, {
    signedIn: true,
    owned: true,
    zip: null,
  });
  fixture.profile.onlineOnly = true;
  const before = structuredClone(fixture.profile);
  await page.goto(locationPath);
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);
  await expect(page.locator('#zipcode')).toHaveCount(0);
  await page.getByRole('link', { name: '6. Photos', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(
    page.getByRole('radio', {
      name: 'Public visiting address',
      exact: true,
    })
  ).toBeFocused();
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);
  await page.keyboard.down('ArrowDown');
  try {
    await expect(
      page.getByRole('radio', {
        name: 'Online business, without a public storefront',
        exact: true,
      })
    ).toBeChecked();
  } finally {
    await page.keyboard.up('ArrowDown');
  }
  expect(fixture.writes).toHaveLength(0);
  expect(fixture.profile).toEqual(before);
  await page.getByLabel('Business base ZIP code').fill('33138');
  await page
    .getByRole('button', { name: 'Save ZIP and continue', exact: true })
    .click();
  await expectWizard(page, 2);
  expect(fixture.writes[0].body).toEqual({
    location_mode: 'online',
    primary_address: { zipcode: '33138' },
  });
  expect(fixture.profile).toEqual({
    ...before,
    addressPostalCode: '33138',
    addressLocality: zipAreas['33138'].city,
    addressRegion: zipAreas['33138'].region,
    geo: withOnlineZipArea(before.geo, zipAreas['33138']),
  });
  expect(fixture.switches).toHaveLength(0);
});

test('the chosen ZIP-only mode stays stable during verification and retries lookup failures without premature changes', async ({
  page,
}) => {
  const fixture = await fixtures(page, {
    signedIn: true,
    owned: true,
    hasAddress: true,
    zip: null,
    zipLookupUnavailable: true,
  });
  const before = structuredClone(fixture.profile);
  const { promise: pendingSave, resolve: releaseSave } =
    Promise.withResolvers<void>();
  let checking = false;
  await page.route('**/api/profile/saveAddress?listingId=*', async (route) => {
    checking = true;
    await pendingSave;
    await route.fallback();
  });
  await page.goto(locationPath);
  await page
    .getByRole('radio', {
      name: 'Online business, without a public storefront',
      exact: true,
    })
    .click();
  const zip = page.locator('#zipcode');
  await zip.fill('33138');
  await page
    .getByRole('button', { name: 'Save ZIP and continue', exact: true })
    .click();
  try {
    await expect.poll(() => checking).toBe(true);
    await expect(
      page.getByRole('button', { name: 'Saving ZIP...', exact: true })
    ).toBeDisabled();
    await expect(zip).toHaveAttribute('readonly', '');
    await expect(
      page.getByRole('radio', { name: 'Public visiting address', exact: true })
    ).toBeDisabled();
    await expect(page.getByRole('radio', { name: /Keep current/ })).toHaveCount(
      0
    );
    await expect(
      page.getByRole('button', { name: /Keep location/ })
    ).toHaveCount(0);
    await expect(zip).toHaveValue('33138');
    expect(fixture.profile).toEqual(before);
  } finally {
    releaseSave();
  }
  await expect(page.locator('#address-save-error')).toContainText(
    'temporarily unavailable'
  );
  await expect(zip).toBeFocused();
  await expect(zip).toHaveAttribute('aria-invalid', 'true');
  await expect(zip).toHaveAttribute(
    'aria-describedby',
    'base-zip-note address-save-error'
  );
  await expect(
    page.getByRole('button', { name: 'Save ZIP and continue', exact: true })
  ).toBeEnabled();
  expect(fixture.profile).toEqual(before);
  fixture.restoreZipLookup();
  await page
    .getByRole('button', { name: 'Save ZIP and continue', exact: true })
    .click();
  await expectWizard(page, 2);
  expect(fixture.writes).toHaveLength(2);
  expect(fixture.writes.map((write) => write.body)).toEqual([
    { location_mode: 'online', primary_address: { zipcode: '33138' } },
    { location_mode: 'online', primary_address: { zipcode: '33138' } },
  ]);
  expect(fixture.profile.addressLine1).toBeNull();
  expect(fixture.profile.addressLat).toBeNull();
  expect(fixture.profile.counties).toEqual(before.counties);
  expect(fixture.reviewConfirmations).toHaveLength(0);
});

test('unsaved ZIP entry, Back, reload and deep-link flags never create a keep shortcut or change the selected business', async ({
  page,
}) => {
  const fixture = await fixtures(page, {
    signedIn: true,
    owned: true,
    zip: null,
  });
  const before = structuredClone(fixture.profile);
  await page.goto(`${locationPath}&complete=1&confirmed=1&zipcode=33138`);
  await expectWizard(page, 1);
  await expect(page.locator('#zipcode')).toHaveCount(0);
  await page
    .getByRole('radio', {
      name: 'Mobile or by appointment, without a public address',
      exact: true,
    })
    .click();
  await expect(page.locator('#zipcode')).toHaveValue('');
  await page.locator('#zipcode').fill('00501');
  await page.getByRole('link', { name: '2. Description', exact: true }).click();
  await expectWizard(page, 2);
  await page.getByRole('link', { name: 'Back', exact: true }).click();
  await expectWizard(page, 1);
  await expect(page.locator('#zipcode')).toHaveCount(0);
  await expect(page.getByRole('radio', { name: /Keep current/ })).toHaveCount(
    0
  );
  await expect(
    page.getByRole('button', { name: 'Continue', exact: true })
  ).toBeVisible();
  await page.reload();
  await expectWizard(page, 1);
  await expect(page.locator('#zipcode')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Keep location/ })).toHaveCount(
    0
  );
  expect(fixture.profile).toEqual(before);
  expect(fixture.writes).toHaveLength(0);
  expect(fixture.reviewConfirmations).toHaveLength(0);
  expectListingReads(fixture.reads);
  expect(fixture.switches).toHaveLength(0);
});

test('an unpublished business stays manageable without offering a broken public listing destination', async ({
  page,
}) => {
  const fixture = await fixtures(page, {
    signedIn: true,
    owned: true,
    unpublished: true,
  });
  await page.goto(entryPath);
  await expect(
    page.getByText('This listing is not public yet.', { exact: false })
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'View the public listing', exact: true })
  ).toHaveCount(0);
  await page
    .getByRole('link', { name: 'Review your listing', exact: true })
    .click();
  await page.getByRole('link', { name: '6. Photos', exact: true }).click();
  await page
    .getByRole('button', {
      name: 'Continue to confirmation',
      exact: true,
    })
    .click();
  await confirmReview(page);
  await expect(
    page.getByRole('heading', { name: 'Your review is complete', exact: true })
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'View updated listing', exact: true })
  ).toHaveCount(0);
  await expect(
    page.getByRole('link', { name: 'Manage this business', exact: true })
  ).toHaveAttribute('href', reviewPath);
  expect(fixture.claims).toHaveLength(0);
});

test('online location uses the existing ZIP validation and does not submit a previous street or exact point', async ({
  page,
}) => {
  const fixture = await fixtures(page, {
    signedIn: true,
    owned: true,
    hasAddress: true,
    zip: null,
  });
  await page.goto(`/account/profile/address?listingId=${listingId}`);
  await page
    .getByRole('radio', {
      name: 'Online business, without a public storefront',
      exact: true,
    })
    .click();
  await expect(page.getByLabel('Street address', { exact: true })).toBeHidden();
  await expect(page.getByLabel('Latitude', { exact: true })).toBeHidden();
  await page.getByLabel('Business base ZIP code').fill('bad-zip');
  await page
    .getByRole('button', { name: 'Save ZIP and continue', exact: true })
    .click();
  expect(fixture.writes).toHaveLength(0);
  await page.getByLabel('Business base ZIP code').fill('33138');
  await page
    .getByRole('button', { name: 'Save ZIP and continue', exact: true })
    .click();
  await expect(
    page.getByLabel('About this business', { exact: true })
  ).toBeVisible();
  expect(fixture.writes[0].body).toMatchObject({
    location_mode: 'online',
    primary_address: { zipcode: '33138' },
  });
  expect(fixture.writes[0].body.primary_address).not.toHaveProperty('street1');
  expect(fixture.writes[0].body.primary_address).not.toHaveProperty('lat');
  expect(fixture.profile.addressLine1).toBeNull();
  expect(fixture.profile.addressLat).toBeNull();
});

test('mobile location keeps the required ZIP while explicitly clearing a previous public address', async ({
  page,
}) => {
  const fixture = await fixtures(page, {
    signedIn: true,
    owned: true,
    hasAddress: true,
    zip: null,
  });
  await page.goto(`/account/profile/address?listingId=${listingId}`);
  await page
    .getByRole('radio', {
      name: 'Mobile or by appointment, without a public address',
      exact: true,
    })
    .click();
  await expect(page.getByLabel('Street address', { exact: true })).toBeHidden();
  await page.getByLabel('Business base ZIP code').fill('33138');
  await page
    .getByRole('button', { name: 'Save ZIP and continue', exact: true })
    .click();
  await expect(
    page.getByLabel('About this business', { exact: true })
  ).toBeVisible();
  expect(fixture.writes[0].body).toMatchObject({
    location_mode: 'mobile',
    primary_address: {
      zipcode: '33138',
    },
  });
});

test('a failed location save stays on the form and explains the failure', async ({
  page,
}) => {
  const fixture = await fixtures(page, {
    signedIn: true,
    owned: true,
    addressFailure: true,
    zip: null,
  });
  await page.goto(`/account/profile/address?listingId=${listingId}`);
  await page
    .getByRole('radio', {
      name: 'Online business, without a public storefront',
      exact: true,
    })
    .click();
  await page.getByLabel('Business base ZIP code').fill('33138');
  await page
    .getByRole('button', { name: 'Save ZIP and continue', exact: true })
    .click();
  await expect(
    page
      .getByRole('alert')
      .filter({ hasText: 'ZIP location lookup is temporarily unavailable.' })
      .first()
  ).toBeVisible();
  await expect(page).toHaveURL(
    new RegExp(`/account/profile/address\\?listingId=${listingId}$`)
  );
  expect(fixture.profile.addressPostalCode).toBeNull();
});

test('anonymous verification returns through sign-in without spending the claim link', async ({
  page,
}) => {
  const fixture = await fixtures(page);
  await page.goto(verificationPath);
  const link = page.getByRole('link', {
    name: 'Sign in to finish claiming',
    exact: true,
  });
  await expect(link).toBeVisible();
  const signInUrl = new URL(
    (await link.getAttribute('href')) ?? '',
    'http://fixture.test'
  );
  expect(signInUrl.searchParams.get('callbackUrl')).toBe(verificationPath);
  expect(fixture.verifications).toHaveLength(0);
  fixture.signIn();
  await page.goto(verificationPath);
  await expect(
    page.getByRole('link', { name: 'Review your listing', exact: true })
  ).toHaveAttribute('href', reviewPath);
  expect(fixture.verifications).toHaveLength(1);
});

test('wrong-account verification provides an account switch and keeps the original return token', async ({
  page,
}) => {
  const fixture = await fixtures(page, { signedIn: true, wrongAccount: true });
  await page.goto(verificationPath);
  await expect(applicationAlerts(page)).toContainText('different account');
  await page
    .getByRole('button', {
      name: 'Use the account that requested this link',
      exact: true,
    })
    .click();
  await expect(page).toHaveURL(/\/signin\?callbackUrl=/);
  expect(new URL(page.url()).searchParams.get('callbackUrl')).toBe(
    verificationPath
  );
  fixture.signIn();
  await page.goto(verificationPath);
  await expect(
    page.getByRole('link', { name: 'Review your listing', exact: true })
  ).toHaveAttribute('href', reviewPath);
  expect(fixture.verifications).toHaveLength(2);
});

for (const state of ['expired', 'used'] as const) {
  test(`${state} verification returns to the same listing for recovery`, async ({
    page,
  }) => {
    const fixture = await fixtures(page, {
      signedIn: true,
      owned: state === 'used',
      verification: state,
    });
    await page.goto(verificationPath);
    await expect(applicationAlerts(page)).toContainText(
      'expired or already been used'
    );
    const recovery = page.getByRole('link', {
      name: 'Return to this listing or request a new link',
      exact: true,
    });
    await expect(recovery).toHaveAttribute('href', entryPath);
    await recovery.click();
    if (state === 'used') {
      await expect(
        page.getByRole('link', { name: 'Review your listing', exact: true })
      ).toBeVisible();
    } else {
      await expect(
        page.getByRole('button', {
          name: 'Send ownership verification email',
          exact: true,
        })
      ).toBeVisible();
    }
    expect(fixture.claims).toHaveLength(0);
  });
}

test('another owner, a missing listing and a missing ID have clear safe outcomes', async ({
  page,
}) => {
  const fixture = await fixtures(page, { signedIn: true, otherOwner: true });
  await page.goto(entryPath);
  await expect(page.getByText(/managed by another account/)).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Send ownership verification email' })
  ).toHaveCount(0);
  await page.goto('/listings/claim/start?id=legacy-source-id');
  await expect(applicationAlerts(page)).toContainText('could not be found');
  await page.goto('/listings/claim/start');
  await expect(applicationAlerts(page)).toContainText('No listing selected');
  await page.goto('/listings/review');
  await expect(
    page.getByRole('heading', { name: 'No listing selected', exact: true })
  ).toBeVisible();
  await page.goto('/listings/claim');
  await expect(applicationAlerts(page)).toContainText('missing its token');
  expect(fixture.claims).toHaveLength(0);
  expect(fixture.writes).toHaveLength(0);
});

for (const wrongProfileRead of [false, true]) {
  test(`an unauthorized or mismatched private read never displays another active profile (${wrongProfileRead})`, async ({
    page,
  }) => {
    const fixture = await fixtures(page, {
      signedIn: true,
      owned: true,
      forbiddenRead: !wrongProfileRead,
      wrongProfileRead,
    });
    await page.goto(`/account/profile/contact?listingId=${listingId}`);
    await expect(
      page.getByRole('heading', {
        name: 'This business could not be opened',
        exact: true,
      })
    ).toBeVisible();
    await expect(
      page.getByLabel('Listing contact email', { exact: true })
    ).toHaveCount(0);
    await expect(
      page.getByText('private-other@test.invalid', { exact: true })
    ).toHaveCount(0);
    expect(fixture.writes).toHaveLength(0);
    expectListingReads(fixture.reads);
  });
}

test('the mobile review keeps photos unchanged and offers exact-business completion links', async ({
  page,
}) => {
  const fixture = await fixtures(page, { signedIn: true, owned: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/account/profile/images?listingId=${listingId}`);
  await expect(
    page.getByRole('navigation', { name: 'Listing review', exact: true })
  ).toBeVisible();
  await page
    .getByRole('button', {
      name: 'Continue to confirmation',
      exact: true,
    })
    .click();
  await confirmReview(page);
  await expect(
    page.getByRole('heading', { name: 'Your review is complete', exact: true })
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'View updated listing', exact: true })
  ).toHaveAttribute('href', `/listings/${listingId}`);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth
    )
  ).toBe(true);
  await page.screenshot({
    path: test.info().outputPath('listing-review-mobile.png'),
    fullPage: true,
  });
  expect(fixture.writes).toHaveLength(0);
});

test('Photos requires a saved primary photo and rejects both empty continuation and gallery-only selections', async ({
  page,
}) => {
  const fixture = await fixtures(page, {
    signedIn: true,
    owned: true,
    primaryPhoto: null,
    refreshState: 'active',
  });
  const before = structuredClone(fixture.profile);
  await page.goto(`/account/profile/images?listingId=${listingId}`);
  const primary = page.locator('#images_primary');
  await expect(primary).toHaveAttribute('aria-required', 'true');
  await expect(
    page.getByText('Gallery photos are optional.', { exact: false })
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Continue to confirmation', exact: true })
    .click();
  await expect(applicationAlerts(page)).toHaveText(
    LISTING_PRIMARY_PHOTO_REQUIRED_MESSAGE
  );
  await expect(primary).toBeFocused();
  await page.locator('#images_gallery2').setInputFiles({
    name: 'gallery.png',
    mimeType: 'image/png',
    buffer: image,
  });
  await page
    .getByRole('button', { name: 'Save and continue', exact: true })
    .click();
  await expect(applicationAlerts(page)).toHaveText(
    LISTING_PRIMARY_PHOTO_REQUIRED_MESSAGE
  );
  await expect(primary).toBeFocused();
  await expectWizard(page, 6);
  expect(fixture.writes).toHaveLength(0);
  expect(fixture.reviewConfirmations).toHaveLength(0);
  expect(fixture.profile).toEqual(before);
});

test('gallery updates keep an existing primary and advance only after the scoped saved profile is refetched', async ({
  page,
}) => {
  const fixture = await fixtures(page, { signedIn: true, owned: true });
  const primary = fixture.profile.primaryImageCdn;
  await page.goto(`/account/profile/images?listingId=${listingId}`);
  await expect(page.locator('#images_primary')).toHaveAttribute(
    'aria-required',
    'false'
  );
  await page.locator('#images_gallery2').setInputFiles({
    name: 'gallery.png',
    mimeType: 'image/png',
    buffer: image,
  });
  const refetched = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      url.pathname === '/api/getProfile' &&
      url.searchParams.get('listingId') === listingId
    );
  });
  await page
    .getByRole('button', { name: 'Save and continue', exact: true })
    .click();
  await (await refetched).finished();
  await expect(page).toHaveURL(`${reviewPath}&complete=1`);
  expect(fixture.profile.primaryImageCdn).toBe(primary);
  expect((fixture.profile.images as Record<string, unknown>).gallery2CDN).toBe(
    'https://files.test.invalid/new-gallery2.png'
  );
  expect(fixture.writes).toEqual([
    { path: '/api/profile/upload', listingId, body: { uploaded: true } },
  ]);
  expect(fixture.profile.lastReviewedAt).toBeNull();
  expect(fixture.reviewConfirmations).toHaveLength(0);
});

test('a new primary remains pending through upload and refetch before Photos can advance or restore a listing', async ({
  page,
}) => {
  const fixture = await fixtures(page, {
    signedIn: true,
    owned: true,
    primaryPhoto: null,
    refreshState: 'paused',
  });
  let releaseUpload: (() => void) | undefined;
  let releaseRead: (() => void) | undefined;
  let readStarted: (() => void) | undefined;
  let uploaded = false;
  const uploadGate = new Promise<void>((resolve) => {
    releaseUpload = resolve;
  });
  const readGate = new Promise<void>((resolve) => {
    releaseRead = resolve;
  });
  const refetchStarted = new Promise<void>((resolve) => {
    readStarted = resolve;
  });
  const primaryUrl = 'https://files.test.invalid/saved-primary.png';
  await page.route(
    '**/api/profile/upload?listingId=public-business-id',
    async (route) => {
      await uploadGate;
      uploaded = true;
      fixture.profile.primaryImageCdn = primaryUrl;
      (fixture.profile.images as Record<string, unknown>).primaryCDN =
        primaryUrl;
      await route.fulfill({
        json: {
          success: true,
          data: { id: listingId, primaryImageCdn: primaryUrl },
        },
      });
    }
  );
  await page.route(
    '**/api/getProfile?listingId=public-business-id',
    async (route) => {
      if (!uploaded) return route.fallback();
      readStarted?.();
      await readGate;
      await route.fulfill({ json: { success: true, data: fixture.profile } });
    }
  );
  await page.goto(`/account/profile/images?listingId=${listingId}`);
  await page.locator('#images_primary').setInputFiles({
    name: 'primary.webp',
    mimeType: 'image/webp',
    buffer: image,
  });
  const uploadStarted = page.waitForRequest(
    (request) => new URL(request.url()).pathname === '/api/profile/upload'
  );
  await page
    .getByRole('button', { name: 'Save and continue', exact: true })
    .click();
  expect(
    new URL((await uploadStarted).url()).searchParams.get('listingId')
  ).toBe(listingId);
  await expect(
    page.getByRole('button', { name: 'Uploading...', exact: true })
  ).toBeDisabled();
  await expect(page.locator('#images_primary')).toBeDisabled();
  const back = page
    .locator('main form')
    .getByRole('link', { name: 'Back', exact: true });
  await expect(back).toHaveAttribute('aria-disabled', 'true');
  await back.click({ force: true });
  await expect(page).toHaveURL(
    `/account/profile/images?listingId=${listingId}`
  );
  expect(fixture.profile.primaryImageCdn).toBeNull();
  releaseUpload?.();
  await refetchStarted;
  await expect(
    page.getByRole('button', { name: 'Uploading...', exact: true })
  ).toBeDisabled();
  await expect(page).toHaveURL(
    `/account/profile/images?listingId=${listingId}`
  );
  expect(fixture.profile.lastReviewedAt).toBeNull();
  expect(fixture.profile.active).toBe(false);
  expect(fixture.reviewConfirmations).toHaveLength(0);
  releaseRead?.();
  await expect(page).toHaveURL(`${reviewPath}&complete=1`);
  await confirmReview(page);
  expect(fixture.profile.primaryImageCdn).toBe(primaryUrl);
  expect(fixture.profile.active).toBe(true);
  expect(fixture.reviewConfirmations).toHaveLength(1);
});

for (const outcome of [
  { label: 'empty success', data: undefined },
  { label: 'empty primary', data: { id: listingId, primaryImageCdn: '' } },
  {
    label: 'other business',
    data: {
      id: 'other-business',
      primaryImageCdn: 'https://files.test.invalid/other.png',
    },
  },
  {
    label: 'personal avatar',
    data: {
      id: 'personal-id',
      primaryImageCdn: 'https://files.test.invalid/avatar.png',
    },
  },
  {
    label: 'site placeholder',
    data: { id: listingId, primaryImageCdn: '/logos/logo.png' },
  },
]) {
  test(`an ${outcome.label} upload response cannot count as a saved business primary photo`, async ({
    page,
  }) => {
    const fixture = await fixtures(page, {
      signedIn: true,
      owned: true,
      primaryPhoto: null,
    });
    await page.route(
      '**/api/profile/upload?listingId=public-business-id',
      (route) => route.fulfill({ json: { success: true, data: outcome.data } })
    );
    await page.goto(`/account/profile/images?listingId=${listingId}`);
    await page.locator('#images_primary').setInputFiles({
      name: 'primary.png',
      mimeType: 'image/png',
      buffer: image,
    });
    await page
      .getByRole('button', { name: 'Save and continue', exact: true })
      .click();
    await expect(applicationAlerts(page)).toContainText(
      'saved primary photo could not be verified'
    );
    await expectWizard(page, 6);
    expect(
      await page
        .locator('#images_primary')
        .evaluate((input: HTMLInputElement) => input.files?.length)
    ).toBe(1);
    expect(fixture.profile.primaryImageCdn).toBeNull();
    expect(fixture.profile.lastReviewedAt).toBeNull();
    expect(fixture.reviewConfirmations).toHaveLength(0);
  });
}

for (const outcome of [
  'removed primary',
  'wrong business',
  'unavailable read',
]) {
  test(`a ${outcome} on upload refetch cannot advance using an earlier saved-photo response`, async ({
    page,
  }) => {
    const fixture = await fixtures(page, {
      signedIn: true,
      owned: true,
      primaryPhoto: null,
    });
    let uploaded = false;
    await page.route(
      '**/api/profile/upload?listingId=public-business-id',
      (route) => {
        uploaded = true;
        return route.fulfill({
          json: {
            success: true,
            data: {
              id: listingId,
              primaryImageCdn: 'https://files.test.invalid/saved-primary.png',
            },
          },
        });
      }
    );
    await page.route(
      '**/api/getProfile?listingId=public-business-id',
      (route) => {
        if (!uploaded) return route.fallback();
        return route.fulfill({
          status: outcome === 'unavailable read' ? 503 : 200,
          json:
            outcome === 'unavailable read'
              ? { error: 'Fixture saved-profile read unavailable' }
              : {
                  success: true,
                  data: {
                    ...fixture.profile,
                    id:
                      outcome === 'wrong business'
                        ? 'other-business'
                        : listingId,
                  },
                },
        });
      }
    );
    await page.goto(`/account/profile/images?listingId=${listingId}`);
    await page.locator('#images_primary').setInputFiles({
      name: 'primary.png',
      mimeType: 'image/png',
      buffer: image,
    });
    await page
      .getByRole('button', { name: 'Save and continue', exact: true })
      .click();
    await expect(applicationAlerts(page)).toBeVisible();
    await expect(page).toHaveURL(
      `/account/profile/images?listingId=${listingId}`
    );
    await expect(
      page.getByRole('heading', {
        name: 'Confirm your listing information',
        exact: true,
      })
    ).toHaveCount(0);
    expect(fixture.profile.lastReviewedAt).toBeNull();
    expect(fixture.reviewConfirmations).toHaveLength(0);
  });
}

test('a failed primary upload keeps the unsaved selection on Photos and never satisfies final confirmation', async ({
  page,
}) => {
  const fixture = await fixtures(page, {
    signedIn: true,
    owned: true,
    primaryPhoto: null,
    uploadFailure: true,
  });
  await page.goto(`/account/profile/images?listingId=${listingId}`);
  await page.locator('#images_primary').setInputFiles({
    name: 'primary.png',
    mimeType: 'image/png',
    buffer: image,
  });
  await page
    .getByRole('button', { name: 'Save and continue', exact: true })
    .click();
  await expect(applicationAlerts(page)).toHaveText(
    'Photo storage is temporarily unavailable.'
  );
  await expectWizard(page, 6);
  expect(
    await page
      .locator('#images_primary')
      .evaluate((input: HTMLInputElement) => input.files?.length)
  ).toBe(1);
  expect(fixture.profile.primaryImageCdn).toBeNull();
  expect(fixture.profile.lastReviewedAt).toBeNull();
  expect(fixture.reviewConfirmations).toHaveLength(0);
});

test('keeping an existing photo still checks its current saved value before continuing', async ({
  page,
}) => {
  const fixture = await fixtures(page, { signedIn: true, owned: true });
  await page.goto(`/account/profile/images?listingId=${listingId}`);
  await expect(
    page.getByRole('img', { name: 'Primary', exact: true })
  ).toBeVisible();
  fixture.profile.primaryImageCdn = null;
  (fixture.profile.images as Record<string, unknown>).primaryCDN = null;
  await page
    .getByRole('button', { name: 'Continue to confirmation', exact: true })
    .click();
  await expect(applicationAlerts(page)).toHaveText(
    LISTING_PRIMARY_PHOTO_REQUIRED_MESSAGE
  );
  await expectWizard(page, 6);
  expect(fixture.writes).toHaveLength(0);
  expect(fixture.reviewConfirmations).toHaveLength(0);
});

test('a direct final-check link with historical confirmation flags cannot succeed without a current saved primary', async ({
  page,
}) => {
  const fixture = await fixtures(page, {
    signedIn: true,
    owned: true,
    primaryPhoto: null,
  });
  fixture.profile.lastReviewedAt = '2025-01-01T00:00:00Z';
  const before = structuredClone(fixture.profile);
  await page.goto(
    `${reviewPath}&complete=1&confirmed=1&primaryPhotoSaved=true`
  );
  await expect(
    page.getByRole('heading', { name: 'Your review is complete', exact: true })
  ).toHaveCount(0);
  await expect(
    page.getByRole('link', {
      name: 'Add or check primary photo in Photos',
      exact: true,
    })
  ).toHaveAttribute('href', `/account/profile/images?listingId=${listingId}`);
  await page
    .getByRole('checkbox', { name: /I reviewed this business/ })
    .check();
  await expect(
    page.getByRole('button', {
      name: 'Confirm business information',
      exact: true,
    })
  ).toBeDisabled();
  expect(fixture.profile).toEqual(before);
  expect(fixture.reviewConfirmations).toHaveLength(0);
  expect(fixture.writes).toHaveLength(0);
});

test('stale photo removal is denied at final confirmation without restoring an overdue business or erasing history', async ({
  page,
}) => {
  const fixture = await fixtures(page, {
    signedIn: true,
    owned: true,
    refreshState: 'paused',
  });
  fixture.profile.lastReviewedAt = '2025-01-01T00:00:00Z';
  await page.goto(`${reviewPath}&complete=1`);
  await expect(
    page.getByRole('heading', {
      name: 'Confirm your listing information',
      exact: true,
    })
  ).toBeVisible();
  fixture.profile.primaryImageCdn = null;
  (fixture.profile.images as Record<string, unknown>).primaryCDN = null;
  const before = structuredClone(fixture.profile);
  await page
    .getByRole('checkbox', { name: /I reviewed this business/ })
    .check();
  await page
    .getByRole('button', { name: 'Confirm business information', exact: true })
    .click();
  await expect(applicationAlerts(page)).toHaveText(
    LISTING_PRIMARY_PHOTO_REQUIRED_MESSAGE
  );
  await expect(
    page.getByRole('link', {
      name: 'Add or check primary photo in Photos',
      exact: true,
    })
  ).toHaveAttribute('href', `/account/profile/images?listingId=${listingId}`);
  await expect(
    page.getByRole('heading', { name: 'Your review is complete', exact: true })
  ).toHaveCount(0);
  expect(fixture.profile).toEqual(before);
  expect(fixture.profile.active).toBe(false);
  expect(fixture.reviewConfirmations).toHaveLength(1);
  expect(fixture.writes).toHaveLength(0);
});

for (const viewport of [
  { width: 1280, height: 900, label: 'desktop' },
  { width: 390, height: 844, label: 'mobile' },
]) {
  test.describe(`Photos at ${viewport.label} size`, () => {
    test.use({
      hasTouch: viewport.label !== 'desktop',
      isMobile: viewport.label !== 'desktop',
    });
    for (const saved of [false, true]) {
      test(`actual ${viewport.label} Photos shows the ${saved ? 'existing' : 'required'} primary state with a bottom footer`, async ({
        page,
      }) => {
        const fixture = await fixtures(page, {
          signedIn: true,
          owned: true,
          primaryPhoto: saved ? undefined : null,
          refreshState: 'held',
        });
        await page.setViewportSize(viewport);
        await page.goto(`/account/profile/images?listingId=${listingId}`);
        await expectWizard(page, 6);
        await expect(
          page.getByText(
            saved
              ? 'Your saved primary photo meets this requirement. Continue without a new upload to keep it.'
              : 'Required: choose and save a primary photo for this business. Gallery photos alone do not meet this requirement.',
            { exact: true }
          )
        ).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        if (!saved) {
          const next = page.getByRole('button', {
            name: 'Continue to confirmation',
            exact: true,
          });
          if (viewport.label === 'desktop') await next.click();
          else await next.tap();
          await expect(applicationAlerts(page)).toHaveText(
            LISTING_PRIMARY_PHOTO_REQUIRED_MESSAGE
          );
        }
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({
          path: test
            .info()
            .outputPath(
              `photos-${saved ? 'existing' : 'required'}-${viewport.label}-top.png`
            ),
        });
        await page.locator('#images_primary').scrollIntoViewIfNeeded();
        await page.screenshot({
          path: test
            .info()
            .outputPath(
              `photos-${saved ? 'existing' : 'required'}-${viewport.label}-primary.png`
            ),
        });
        await expectReviewFooter(page);
        await page.screenshot({
          path: test
            .info()
            .outputPath(
              `photos-${saved ? 'existing' : 'required'}-${viewport.label}.png`
            ),
        });
        expect(fixture.writes).toHaveLength(0);
        expect(fixture.reviewConfirmations).toHaveLength(0);
      });
    }
  });
}

for (const viewport of [
  { width: 1440, height: 900, label: 'desktop' },
  { width: 390, height: 844, label: 'mobile' },
  { width: 320, height: 740, label: 'narrow' },
]) {
  test(`invitation signup guidance names the exact business safely before the CTA at ${viewport.label} size`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    const fixture = await fixtures(page, { newAccount: true });
    const name = 'Art & Makers <studio> "South"';
    fixture.profile.name = name;
    await page.goto(invitationPath);
    const guidance = page.getByText(
      'New to Pana? Create an account with Google or an email you control. Your login email does not have to match the business email on this listing.',
      { exact: true }
    );
    const nextStep = page.getByText(
      `After signing in, you will return here to confirm that you manage ${name} and review its details.`,
      { exact: true }
    );
    const choose = page.getByRole('link', {
      name: 'Sign in or create an account',
      exact: true,
    });
    await expect(guidance).toBeVisible();
    await expect(
      page.getByText('Already a member? Sign in to your Pana account.', {
        exact: true,
      })
    ).toBeVisible();
    await expect(nextStep.locator('strong')).toHaveText(name);
    await expect(
      page.getByRole('heading', { name, exact: true })
    ).toBeVisible();
    await expect(page.locator('studio')).toHaveCount(0);
    await expect(choose).toHaveAttribute(
      'href',
      `/signin?callbackUrl=${encodeURIComponent(invitationReturn)}`
    );
    for (const paragraph of [guidance, nextStep]) {
      expect(
        await paragraph.evaluate((element) => {
          const link = document.querySelector('a[href^="/signin?"]');
          return (
            link !== null &&
            Boolean(
              element.compareDocumentPosition(link) &
              Node.DOCUMENT_POSITION_FOLLOWING
            )
          );
        })
      ).toBe(true);
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth)
    ).toBeLessThanOrEqual(viewport.width);
    await page.screenshot({
      path: test.info().outputPath(`invitation-signup-${viewport.label}.png`),
      fullPage: true,
    });
    expect(fixture.signIns).toHaveLength(0);
    expect(fixture.invitationAcceptances).toHaveLength(0);
    expect(fixture.verifications).toHaveLength(0);
    expect(fixture.writes).toHaveLength(0);
  });
}

test('invitation opening and scanner inspection never sign in, claim, email or expose private contacts and proof in network URLs', async ({
  page,
}) => {
  const fixture = await fixtures(page, { newAccount: true });
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  await page.goto(invitationPath);
  await expect(
    page.getByRole('heading', {
      name: 'Review and claim your listing',
      exact: true,
    })
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Ana Bakery', exact: true })
  ).toBeVisible();
  await expect(
    page.getByRole('link', {
      name: 'Sign in or create an account',
      exact: true,
    })
  ).toBeVisible();
  await expect(page).toHaveURL(
    new RegExp(`/listings/invite\\?id=${listingId}$`)
  );
  await expect(page.getByText(businessEmail, { exact: true })).toHaveCount(0);
  await expect(
    page.getByText('private-business-phone', { exact: true })
  ).toHaveCount(0);
  await expect(
    page.getByText('pending-private@personal.test', { exact: true })
  ).toHaveCount(0);
  expect(fixture.invitationContexts).toEqual([
    { profileId: listingId, token: invitationToken },
  ]);
  expect(fixture.invitationAcceptances).toHaveLength(0);
  expect(fixture.signIns).toHaveLength(0);
  expect(fixture.claims).toHaveLength(0);
  expect(fixture.verifications).toHaveLength(0);
  expect(fixture.writes).toHaveLength(0);
  expect(
    requests.every(
      (url) => !url.includes(invitationToken) && !url.includes(businessEmail)
    )
  ).toBe(true);
  expect(await page.evaluate(() => document.cookie)).not.toContain(
    invitationCookie
  );
  const cookie = (await page.context().cookies()).find(
    (item) => item.name === invitationCookie
  );
  expect(cookie?.httpOnly).toBe(true);
  expect(cookie?.path).toBe('/api/listings/invitations');
  await page.reload();
  await expect(
    page.getByRole('link', {
      name: 'Sign in or create an account',
      exact: true,
    })
  ).toBeVisible();
  expect(fixture.invitationContexts).toHaveLength(1);
  expect(fixture.invitationAcceptances).toHaveLength(0);
});

test('an invitation returns through chosen-account passwordless sign-in to explicit claim and exact-business review without a second ownership email', async ({
  page,
}) => {
  const fixture = await fixtures(page, { newAccount: true });
  await page.goto(invitationPath);
  const choose = page.getByRole('link', {
    name: 'Sign in or create an account',
    exact: true,
  });
  await expect(choose).toBeVisible();
  const signInUrl = new URL(
    (await choose.getAttribute('href')) ?? '',
    'https://fixture.test'
  );
  expect(signInUrl.searchParams.get('callbackUrl')).toBe(invitationReturn);
  expect(signInUrl.href).not.toContain(invitationToken);
  await choose.click();
  await expect(
    page.getByRole('heading', {
      name: 'Create an account or sign in',
      exact: true,
    })
  ).toBeVisible();
  const emailOption = page.getByRole('button', {
    name: 'Continue with email',
    exact: true,
  });
  if (await emailOption.isVisible()) await emailOption.click();
  await page.getByPlaceholder('your@email.com').fill(accountEmail);
  await page
    .getByRole('button', { name: 'Email me a link', exact: true })
    .click();
  await expect.poll(() => fixture.signIns.length).toBe(1);
  expect(fixture.signIns[0].email).toBe(accountEmail);
  expect(fixture.signIns[0].callbackURL).not.toContain(invitationToken);
  const callback = new URL(String(fixture.signIns[0].callbackURL));
  expect(`${callback.pathname}${callback.search}`).toBe(invitationReturn);
  const signInStatus = page.locator('#signin-card').getByRole('status');
  await expect(signInStatus).toContainText(
    `Check ${accountEmail} for your Pana sign-in link.`
  );
  await expect(signInStatus).toContainText(
    "Open it in this browser to continue. If it's missing, check Spam or Junk."
  );
  expect(fixture.invitationAcceptances).toHaveLength(0);
  expect(fixture.reviewConfirmations).toHaveLength(0);
  fixture.signIn();
  await page.goto(invitationReturn);
  await expect(page.getByTestId('invitation-account')).toHaveText(accountEmail);
  await expect(
    page.getByRole('button', { name: 'Confirm claim and review', exact: true })
  ).toBeVisible();
  expect(page.url()).not.toContain('/welcome');
  expect(fixture.invitationAcceptances).toHaveLength(0);
  await page
    .getByRole('button', { name: 'Confirm claim and review', exact: true })
    .click();
  await expectWizard(page, 1);
  await expect(page).toHaveURL(
    new RegExp(`/account/profile/address\\?listingId=${listingId}$`)
  );
  expect(fixture.invitationAcceptances).toEqual([
    {
      profileId: listingId,
      action: 'accept',
      expectedOwnerId: 'review-account',
      expectedOwnerEmail: accountEmail,
    },
  ]);
  expect(fixture.claims).toHaveLength(0);
  expect(fixture.verifications).toHaveLength(0);
  expect(fixture.switches).toHaveLength(0);
  expect(
    (await page.context().cookies()).some(
      (cookie) => cookie.name === invitationCookie
    )
  ).toBe(false);
  await page.getByRole('link', { name: '2. Description', exact: true }).click();
  await expect(page.getByLabel('Business name', { exact: true })).toHaveValue(
    'Ana Bakery'
  );
  await page
    .getByLabel('About this business', { exact: true })
    .fill('Refreshed through the invitation');
  await page
    .getByRole('button', { name: 'Save and continue', exact: true })
    .click();
  await expect(
    page.getByRole('checkbox', { name: 'Food', exact: true })
  ).toBeChecked();
  expect(fixture.writes[0]).toMatchObject({
    listingId,
    path: '/api/profile/saveDesc',
    body: { details: 'Refreshed through the invitation' },
  });
});

test('a signed-in visitor confirms the clearly named account, or switches accounts without spending the invitation', async ({
  page,
}) => {
  const fixture = await fixtures(page, { signedIn: true, wrongAccount: true });
  await page.goto(invitationPath);
  await expect(page.getByTestId('invitation-account')).toHaveText(accountEmail);
  await expect(
    page.getByRole('button', { name: 'Confirm claim and review', exact: true })
  ).toBeVisible();
  expect(fixture.invitationAcceptances).toHaveLength(0);
  await page
    .getByRole('button', { name: 'Use a different Pana account', exact: true })
    .click();
  await expect(page).toHaveURL(/\/signin\?callbackUrl=/);
  expect(new URL(page.url()).searchParams.get('callbackUrl')).toBe(
    invitationReturn
  );
  expect(fixture.invitationAcceptances).toHaveLength(0);
  fixture.signIn();
  await page.goto(invitationReturn);
  await expect(
    page.getByRole('button', { name: 'Confirm claim and review', exact: true })
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Confirm claim and review', exact: true })
    .click();
  await expectWizard(page, 1);
  expect(fixture.invitationAcceptances[0].expectedOwnerId).toBe(
    'review-account'
  );
  expect(fixture.invitationContexts).toHaveLength(1);
});

test('a changed session cannot silently accept; reloading identifies the new account and still requires confirmation', async ({
  page,
}) => {
  const fixture = await fixtures(page, {
    signedIn: true,
    accountChangesOnAccept: true,
  });
  await page.goto(invitationPath);
  await expect(page.getByTestId('invitation-account')).toHaveText(accountEmail);
  await page
    .getByRole('button', { name: 'Confirm claim and review', exact: true })
    .click();
  await expect(applicationAlerts(page)).toContainText('Your sign-in changed');
  await expect(page).toHaveURL(
    new RegExp(`/listings/invite\\?id=${listingId}$`)
  );
  expect(fixture.invitationAcceptances).toHaveLength(1);
  await page
    .getByRole('button', {
      name: 'Reload and confirm my account again',
      exact: true,
    })
    .click();
  await expect(page.getByTestId('invitation-account')).toHaveText(
    'other@personal.test'
  );
  expect(fixture.invitationAcceptances).toHaveLength(1);
  await page
    .getByRole('button', { name: 'Confirm claim and review', exact: true })
    .click();
  await expectWizard(page, 1);
  expect(fixture.invitationAcceptances[1]).toMatchObject({
    expectedOwnerId: 'deliberately-chosen-other-account',
    expectedOwnerEmail: 'other@personal.test',
  });
  expect(fixture.switches).toHaveLength(0);
});

for (const invitationError of [
  'expired',
  'revoked',
  'contact_changed',
] as const) {
  test(`a ${invitationError} invitation keeps public context and returns to the stable verification path`, async ({
    page,
  }) => {
    const fixture = await fixtures(page, { signedIn: true, invitationError });
    await page.goto(invitationPath);
    await expect(applicationAlerts(page)).toContainText(
      'expired, was replaced or used'
    );
    await expect(
      page.getByRole('heading', { name: 'Ana Bakery', exact: true })
    ).toBeVisible();
    await expect(
      page.getByRole('button', {
        name: 'Confirm claim and review',
        exact: true,
      })
    ).toHaveCount(0);
    await expect(
      page.getByRole('link', { name: 'Return to this listing', exact: true })
    ).toHaveAttribute('href', entryPath);
    expect(fixture.invitationAcceptances).toHaveLength(0);
    expect(fixture.claims).toHaveLength(0);
  });
}

test('already-authorized owners review directly even after proof was consumed or expired; other accounts never gain another owner', async ({
  page,
}) => {
  const fixture = await fixtures(page, {
    signedIn: true,
    owned: true,
    invitationError: 'expired',
  });
  await page.goto(invitationPath);
  await expect(
    page.getByRole('link', { name: 'Review your listing', exact: true })
  ).toHaveAttribute('href', reviewPath);
  await expect(
    page.getByRole('button', { name: 'Confirm claim and review', exact: true })
  ).toHaveCount(0);
  await expect(applicationAlerts(page)).toHaveCount(0);
  expect(fixture.invitationAcceptances).toHaveLength(0);
  expect(fixture.claims).toHaveLength(0);
});

test('a business claimed by someone else is not accepted by invitation inspection or account sign-in', async ({
  page,
}) => {
  const fixture = await fixtures(page, { signedIn: true, otherOwner: true });
  await page.goto(invitationPath);
  await expect(applicationAlerts(page)).toContainText(
    'managed by another account'
  );
  await expect(
    page.getByRole('button', { name: 'Confirm claim and review', exact: true })
  ).toHaveCount(0);
  await expect(
    page.getByRole('button', {
      name: 'Use a different Pana account',
      exact: true,
    })
  ).toBeVisible();
  expect(fixture.invitationAcceptances).toHaveLength(0);
  expect(fixture.claims).toHaveLength(0);
});

test('missing context, a query-only token and malformed invitation links do not authorize or consume a claim', async ({
  page,
}) => {
  const fixture = await fixtures(page, { signedIn: true });
  await page.goto(invitationReturn);
  await expect(applicationAlerts(page)).toContainText(
    'expired, was replaced or used'
  );
  await page.goto(`${invitationReturn}&token=${invitationToken}`);
  await expect(applicationAlerts(page)).toContainText(
    'expired, was replaced or used'
  );
  await page.goto(`${invitationReturn}#token=bad-proof`);
  await expect(applicationAlerts(page)).toContainText('invalid proof');
  await page.goto('/listings/invite');
  await expect(applicationAlerts(page)).toContainText('No listing selected');
  expect(fixture.invitationContexts).toHaveLength(0);
  expect(fixture.invitationAcceptances).toHaveLength(0);
  expect(fixture.signIns).toHaveLength(0);
});

test('a mismatched invitation acceptance response cannot navigate to another business or an external destination', async ({
  page,
}) => {
  const fixture = await fixtures(page, {
    signedIn: true,
    invitationResponseId: 'other-business',
  });
  await page.goto(invitationPath);
  await expect(
    page.getByRole('button', { name: 'Confirm claim and review', exact: true })
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Confirm claim and review', exact: true })
    .click();
  await expect(applicationAlerts(page)).toContainText(
    'Could not confirm ownership'
  );
  await expect(page).toHaveURL(
    new RegExp(`/listings/invite\\?id=${listingId}$`)
  );
  expect(fixture.invitationAcceptances).toHaveLength(1);
});

test('an unavailable business preview cannot show a generic invitation confirmation for an unknown target', async ({
  page,
}) => {
  const fixture = await fixtures(page, {
    signedIn: true,
    invitationPreviewFailure: true,
  });
  await page.goto(invitationPath);
  await expect(applicationAlerts(page)).toContainText(
    'Could not load this business'
  );
  await expect(
    page.getByRole('button', { name: 'Confirm claim and review', exact: true })
  ).toHaveCount(0);
  expect(fixture.invitationAcceptances).toHaveLength(0);
});

test('the mobile invitation is keyboard accessible, identifies the account and keeps its action within the viewport', async ({
  page,
}) => {
  const fixture = await fixtures(page, { signedIn: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(invitationPath);
  await expect(page.getByTestId('invitation-account')).toHaveText(accountEmail);
  const confirm = page.getByRole('button', {
    name: 'Confirm claim and review',
    exact: true,
  });
  await expect(confirm).toBeVisible();
  await confirm.focus();
  await expect(confirm).toBeFocused();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth
    )
  ).toBe(true);
  expect(fixture.invitationAcceptances).toHaveLength(0);
});

test('finishing steps or adding completion query parameters does not confirm an active review cycle', async ({
  page,
}) => {
  const fixture = await fixtures(page, {
    signedIn: true,
    owned: true,
    refreshState: 'active',
  });
  await page.goto(`${reviewPath}&complete=1&confirmed=1`);
  await expect(
    page.getByRole('heading', {
      name: 'Confirm your listing information',
      exact: true,
    })
  ).toBeVisible();
  await expect(
    page.getByRole('button', {
      name: 'Confirm business information',
      exact: true,
    })
  ).toBeDisabled();
  expect(fixture.reviewConfirmations).toHaveLength(0);
  expect(fixture.profile.lastReviewedAt).toBeNull();
  await confirmReview(page);
  expect(fixture.reviewConfirmations).toEqual([
    {
      profileId: listingId,
      action: 'confirm',
      confirmed: true,
      cycleId: 'review-cycle',
      expectedOwnerId: 'review-account',
      expectedOwnerEmail: accountEmail,
    },
  ]);
});

test('a skipped Location step and old confirmation flags cannot restore an overdue admin-owned listing without a ZIP', async ({
  page,
}) => {
  const fixture = await fixtures(page, {
    signedIn: true,
    owned: true,
    admin: true,
    refreshState: 'paused',
    zip: null,
  });
  fixture.profile.lastReviewedAt = '2025-01-01T00:00:00Z';
  const before = structuredClone(fixture.profile);
  await page.goto(`${reviewPath}&complete=1&confirmed=1`);
  await expect(
    page.getByRole('heading', {
      name: 'Confirm your listing information',
      exact: true,
    })
  ).toBeVisible();
  await expect(
    page.getByRole('heading', {
      name: 'Your review is complete',
      exact: true,
    })
  ).toHaveCount(0);
  await page
    .getByRole('checkbox', { name: /I reviewed this business/ })
    .check();
  await page
    .getByRole('button', {
      name: 'Confirm business information',
      exact: true,
    })
    .click();
  await expect(applicationAlerts(page)).toHaveText(US_ZIP_REQUIRED_MESSAGE);
  expect(fixture.profile).toEqual(before);
  const location = page.getByRole('link', {
    name: 'Add or check ZIP in Location',
    exact: true,
  });
  await expect(location).toHaveAttribute('href', locationPath);
  await location.click();
  await expectWizard(page, 1);
  await expect(page.getByLabel('Street address', { exact: true })).toBeHidden();
  await expect(page.locator('#zipcode')).toHaveCount(0);
  await page
    .getByRole('radio', {
      name: 'Mobile or by appointment, without a public address',
      exact: true,
    })
    .click();
  await page.locator('#zipcode').fill('33138');
  await page
    .getByRole('button', {
      name: 'Save ZIP and continue',
      exact: true,
    })
    .click();
  await expectWizard(page, 2);
  expect(fixture.profile.active).toBe(false);
  expect(fixture.profile.lastReviewedAt).toBe(before.lastReviewedAt);
  expect(fixture.profile.onlineOnly).toBe(false);
  expect(fixture.profile.counties).toEqual(before.counties);
  await page.getByRole('link', { name: '6. Photos', exact: true }).click();
  await page
    .getByRole('button', {
      name: 'Continue to confirmation',
      exact: true,
    })
    .click();
  await confirmReview(page);
  expect(fixture.profile.active).toBe(true);
  expect(fixture.profile.lastReviewedAt).not.toBe(before.lastReviewedAt);
  expect(fixture.profile.email).toBe(businessEmail);
  expect(fixture.switches).toHaveLength(0);
  expect(fixture.reviewConfirmations).toHaveLength(2);
});

test('final confirmation checks the current saved ZIP even after a valid Location and review state were loaded', async ({
  page,
}) => {
  const fixture = await fixtures(page, {
    signedIn: true,
    owned: true,
    refreshState: 'active',
  });
  await page.goto(`${reviewPath}&complete=1`);
  await expect(
    page.getByRole('heading', {
      name: 'Confirm your listing information',
      exact: true,
    })
  ).toBeVisible();
  fixture.profile.addressPostalCode = '00000';
  await page
    .getByRole('checkbox', { name: /I reviewed this business/ })
    .check();
  await page
    .getByRole('button', {
      name: 'Confirm business information',
      exact: true,
    })
    .click();
  await expect(applicationAlerts(page)).toContainText(
    'could not recognize that US ZIP'
  );
  await expect(
    page.getByRole('link', {
      name: 'Add or check ZIP in Location',
      exact: true,
    })
  ).toHaveAttribute('href', locationPath);
  expect(fixture.profile.lastReviewedAt).toBeNull();
  expect(fixture.profile.active).toBe(true);
  await expect(
    page.getByRole('heading', {
      name: 'Your review is complete',
      exact: true,
    })
  ).toHaveCount(0);
});

test('a final ZIP lookup outage remains retryable without completing or restoring the listing', async ({
  page,
}) => {
  const fixture = await fixtures(page, {
    signedIn: true,
    owned: true,
    refreshState: 'paused',
    verifiedZip: false,
    zipLookupUnavailable: true,
  });
  const before = structuredClone(fixture.profile);
  await page.goto(`${reviewPath}&complete=1`);
  await page
    .getByRole('checkbox', { name: /I reviewed this business/ })
    .check();
  await page
    .getByRole('button', {
      name: 'Confirm business information',
      exact: true,
    })
    .click();
  await expect(applicationAlerts(page)).toContainText(
    'temporarily unavailable. Please try again.'
  );
  expect(fixture.profile).toEqual(before);
  await expect(
    page.getByRole('link', {
      name: 'Add or check ZIP in Location',
      exact: true,
    })
  ).toHaveAttribute('href', locationPath);
  fixture.restoreZipLookup();
  await confirmReview(page);
  expect(fixture.profile.active).toBe(true);
  expect(fixture.profile.addressPostalCode).toBe('33138');
  expect(fixture.writes).toHaveLength(0);
  expect(fixture.reviewConfirmations).toHaveLength(2);
});

test('keeping a public visiting point without a street does not relabel or remove it as an approximate ZIP location', async ({
  page,
}) => {
  const fixture = await fixtures(page, {
    signedIn: true,
    owned: true,
    hasAddress: true,
  });
  fixture.profile.addressLine1 = null;
  await page.goto(locationPath);
  await page
    .getByRole('radio', {
      name: 'Keep current location details for now',
      exact: true,
    })
    .click();
  await page
    .getByRole('button', {
      name: 'Keep location and continue',
      exact: true,
    })
    .click();
  await expectWizard(page, 2);
  await page.goto(`${reviewPath}&complete=1`);
  await expect(
    page.getByText('Public visiting map point near ZIP 33138 (unchanged)', {
      exact: true,
    })
  ).toBeVisible();
  expect(fixture.profile.addressLat).toBe('25.8');
  expect(fixture.profile.addressLng).toBe('-80.2');
  expect(fixture.writes).toHaveLength(0);
  expect(fixture.profile.onlineOnly).toBe(false);
});

test('a prefilled unverified ZIP+4 is normalized after explicitly choosing mobile', async ({
  page,
}) => {
  const fixture = await fixtures(page, {
    signedIn: true,
    owned: true,
    zip: '00501-1234',
    verifiedZip: false,
  });
  const before = structuredClone(fixture.profile);
  await page.goto(locationPath);
  await expect(page.locator('#zipcode')).toHaveCount(0);
  await page
    .getByRole('radio', {
      name: 'Mobile or by appointment, without a public address',
      exact: true,
    })
    .click();
  await expect(page.locator('#zipcode')).toHaveValue('00501-1234');
  await page
    .getByRole('button', {
      name: 'Save ZIP and continue',
      exact: true,
    })
    .click();
  await expectWizard(page, 2);
  expect(fixture.writes[0].body).toEqual({
    location_mode: 'mobile',
    primary_address: { zipcode: '00501' },
  });
  expect(fixture.profile.counties).toEqual(before.counties);
  expect(fixture.profile.onlineOnly).toBe(false);
  expect(fixture.profile.addressLine1).toBeNull();
  expect(fixture.profile.addressLat).toBeNull();
});

test('an overdue owner with a verified ZIP explicitly restores only the exact business without changing their login', async ({
  page,
}) => {
  const fixture = await fixtures(page, {
    signedIn: true,
    owned: true,
    refreshState: 'paused',
  });
  await page.goto(`${reviewPath}&complete=1`);
  await expect(
    page.getByText(
      'This listing is temporarily hidden because its review is overdue.',
      { exact: true }
    )
  ).toBeVisible();
  expect(fixture.profile.active).toBe(false);
  expect(fixture.reviewConfirmations).toHaveLength(0);
  await confirmReview(page);
  await expect(
    page.getByRole('link', { name: 'View updated listing', exact: true })
  ).toHaveAttribute('href', `/listings/${listingId}`);
  expect(fixture.profile.active).toBe(true);
  expect(fixture.profile.addressPostalCode).toBe('33138');
  expect(fixture.profile.email).toBe(businessEmail);
  expect(fixture.switches).toHaveLength(0);
});

test('staff-hidden businesses can confirm information without automatically becoming public', async ({
  page,
}) => {
  const fixture = await fixtures(page, {
    signedIn: true,
    owned: true,
    refreshState: 'paused',
    staffSuspended: true,
  });
  await page.goto(`${reviewPath}&complete=1`);
  await confirmReview(page);
  await expect(
    page.getByRole('link', { name: 'View updated listing', exact: true })
  ).toHaveCount(0);
  expect(fixture.profile.active).toBe(false);
});

test('a changed review or sign-in stays unconfirmed and offers a reload instead of a success screen', async ({
  page,
}) => {
  const fixture = await fixtures(page, {
    signedIn: true,
    owned: true,
    refreshState: 'active',
    reviewFailure: true,
  });
  await page.goto(`${reviewPath}&complete=1`);
  await page
    .getByRole('checkbox', { name: /I reviewed this business/ })
    .check();
  await page
    .getByRole('button', { name: 'Confirm business information', exact: true })
    .click();
  await expect(applicationAlerts(page)).toContainText(
    'review cycle or sign-in changed'
  );
  await expect(
    page.getByRole('button', { name: 'Reload and confirm again', exact: true })
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Your review is complete', exact: true })
  ).toHaveCount(0);
  expect(fixture.profile.lastReviewedAt).toBeNull();
});

test('owners can opt out of review reminders without confirming, hiding, or editing another business', async ({
  page,
}) => {
  const fixture = await fixtures(page, {
    signedIn: true,
    owned: true,
    refreshState: 'active',
    primaryPhoto: null,
  });
  await page.goto(reviewPath);
  await page.locator('summary').filter({ hasText: 'Review reminders' }).click();
  await page
    .getByRole('button', { name: 'Stop listing-review reminders', exact: true })
    .click();
  await expect(
    page.getByText(/Listing-review reminders are opted out/)
  ).toBeVisible();
  expect(fixture.reviewConfirmations[0].action).toBe('stop_reminders');
  expect(fixture.reviewConfirmations[0].profileId).toBe(listingId);
  expect(fixture.profile.active).toBe(true);
  expect(fixture.profile.lastReviewedAt).toBeNull();
  expect(fixture.writes).toHaveLength(0);
});

test('email opt-out scanners leave the cycle unchanged until the recipient explicitly confirms', async ({
  page,
}) => {
  const fixture = await fixtures(page, { refreshState: 'active' });
  await page.goto(
    `/listings/reminders/stop?cycleId=review-cycle#token=${invitationToken}`
  );
  const button = page.getByRole('button', {
    name: 'Confirm stop reminders',
    exact: true,
  });
  await expect(button).toBeVisible();
  expect(fixture.reminderStops).toHaveLength(0);
  expect(fixture.profile.active).toBe(true);
  await button.click();
  await expect(
    page.getByRole('heading', {
      name: 'Listing reminders stopped',
      exact: true,
    })
  ).toBeVisible();
  expect(fixture.reminderStops).toEqual([
    { cycleId: 'review-cycle', token: invitationToken, action: 'stop' },
  ]);
  expect(fixture.profile.active).toBe(true);
});

test('admin preview does not enroll a campaign; starting the selected listing requires explicit authorization', async ({
  page,
}) => {
  const fixture = await fixtures(page, {
    signedIn: true,
    owned: true,
    admin: true,
  });
  await page.goto(`/admin/listings/${listingId}/refresh`);
  await expect(
    page.getByRole('heading', { name: 'Ana Bakery', exact: true })
  ).toBeVisible();
  const start = page.getByRole('button', {
    name: 'Start review reminder cycle',
    exact: true,
  });
  await expect(start).toBeDisabled();
  expect(fixture.reminderControls).toHaveLength(0);
  await page
    .getByRole('checkbox', { name: /I authorize the initial email/ })
    .check();
  await start.click();
  await expect(
    page.getByText('Cycle status: queued', { exact: true })
  ).toBeVisible();
  expect(fixture.reminderControls[0]).toMatchObject({
    profileId: listingId,
    action: 'start',
    confirmed: true,
    expectedActorId: 'review-account',
  });
  expect(fixture.profile.active).toBe(true);
  expect(fixture.claims).toHaveLength(0);
});

test('Back, step pills, reload and final management links stay in the exact-business wizard', async ({
  page,
}) => {
  const fixture = await fixtures(page, {
    signedIn: true,
    owned: true,
    refreshState: 'active',
  });
  await page.goto(reviewPath);
  await expectWizard(page, 1);
  await expect(
    page.getByRole('link', { name: 'Back to listing', exact: true })
  ).toHaveAttribute('href', entryPath);
  await page
    .getByRole('button', { name: 'Keep location and continue', exact: true })
    .click();
  await expectWizard(page, 2);
  await expect(
    page.getByRole('link', { name: 'Back', exact: true })
  ).toHaveAttribute('href', locationPath);
  await page.goBack();
  await expectWizard(page, 1);
  await page.goForward();
  await expectWizard(page, 2);
  await page.getByRole('link', { name: 'Back', exact: true }).click();
  await expectWizard(page, 1);
  await page.getByRole('link', { name: '2. Description', exact: true }).click();
  await page
    .getByLabel('About this business', { exact: true })
    .fill('Saved without changing the active identity');
  await page
    .getByRole('button', { name: 'Save and continue', exact: true })
    .click();
  await expectWizard(page, 3);
  await page.getByRole('link', { name: 'Back', exact: true }).click();
  await expectWizard(page, 2);
  await page.reload();
  await expectWizard(page, 2);
  await expect(
    page.getByLabel('About this business', { exact: true })
  ).toHaveValue('Saved without changing the active identity');
  for (const [index, [key, label]] of wizardSteps.entries()) {
    const link = page
      .getByRole('navigation', { name: 'Listing review', exact: true })
      .getByRole('link', { name: `${index + 1}. ${label}`, exact: true });
    await expect(link).toHaveAttribute(
      'href',
      `/account/profile/${key}?listingId=${listingId}`
    );
  }
  await page.getByRole('link', { name: '6. Photos', exact: true }).click();
  await page
    .getByRole('button', { name: 'Continue to confirmation', exact: true })
    .click();
  await expect(page.getByText('Final check', { exact: true })).toBeVisible();
  await expect(
    page
      .getByRole('navigation', { name: 'Listing review', exact: true })
      .getByRole('link')
  ).toHaveCount(6);
  await page.getByRole('link', { name: 'Back to photos', exact: true }).click();
  await expectWizard(page, 6);
  await page
    .getByRole('button', { name: 'Continue to confirmation', exact: true })
    .click();
  await expect(page.getByText('Final check', { exact: true })).toBeVisible();
  await page.reload();
  expect(fixture.reviewConfirmations).toHaveLength(0);
  expect(fixture.profile.lastReviewedAt).toBeNull();
  await confirmReview(page);
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Your review is complete', exact: true })
  ).toBeVisible();
  expect(fixture.reviewConfirmations).toHaveLength(1);
  await page
    .getByRole('link', { name: 'Manage this business', exact: true })
    .click();
  await expectWizard(page, 1);
  expect(fixture.switches).toHaveLength(0);
  expectListingReads(fixture.reads);
});

for (const [index, [key]] of wizardSteps.entries()) {
  test(`a signed-out ${key} deep link returns to the same business and section after sign-in`, async ({
    page,
  }) => {
    const fixture = await fixtures(page, { owned: true });
    const path = `/account/profile/${key}?listingId=${listingId}`;
    await page.goto(path);
    const signIn = page.getByRole('link', {
      name: 'Sign in to continue',
      exact: true,
    });
    await expect(signIn).toBeVisible();
    expect(
      new URL(
        (await signIn.getAttribute('href')) ?? '',
        'http://fixture.test'
      ).searchParams.get('callbackUrl')
    ).toBe(path);
    expect(fixture.writes).toHaveLength(0);
    expect(fixture.reviewConfirmations).toHaveLength(0);
    fixture.signIn();
    await page.goto(path);
    await expectWizard(page, index + 1);
    expectListingReads(fixture.reads);
    expect(fixture.switches).toHaveLength(0);
  });
}

test('empty, missing and personal listing scopes never become personal editors on any step', async ({
  page,
}) => {
  const fixture = await fixtures(page, { signedIn: true, owned: true });
  for (const scope of ['', 'missing-business', 'personal-id']) {
    for (const [key] of wizardSteps) {
      await page.goto(`/account/profile/${key}?listingId=${scope}`);
      await expect(
        page.getByRole('heading', {
          name: 'This business could not be opened',
          exact: true,
        })
      ).toBeVisible();
      await expect(page.locator('main form')).toHaveCount(0);
    }
  }
  expect(fixture.writes).toHaveLength(0);
  expect(fixture.reviewConfirmations).toHaveLength(0);
  expect(fixture.switches).toHaveLength(0);
});

test('failed description and photo saves preserve the form and never advance to confirmation', async ({
  page,
}) => {
  const fixture = await fixtures(page, {
    signedIn: true,
    owned: true,
    descriptionFailure: true,
    uploadFailure: true,
  });
  await page.goto(`/account/profile/desc?listingId=${listingId}`);
  await page
    .getByLabel('About this business', { exact: true })
    .fill('Keep this unsaved draft visible');
  await page
    .getByRole('button', { name: 'Save and continue', exact: true })
    .click();
  await expect(
    page
      .getByRole('alert')
      .filter({ hasText: 'Could not save this business description.' })
  ).toBeVisible();
  await expectWizard(page, 2);
  await expect(
    page.getByLabel('About this business', { exact: true })
  ).toHaveValue('Keep this unsaved draft visible');
  expect(
    (fixture.profile.descriptions as Record<string, unknown>).details
  ).toBe('Our existing description');
  await page.getByRole('link', { name: '6. Photos', exact: true }).click();
  await page
    .locator('#images_primary')
    .setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: image });
  await page
    .getByRole('button', { name: 'Save and continue', exact: true })
    .click();
  await expect(
    page
      .getByRole('alert')
      .filter({ hasText: 'Photo storage is temporarily unavailable.' })
  ).toBeVisible();
  await expectWizard(page, 6);
  await expect(
    page.getByRole('img', { name: 'Primary', exact: true })
  ).toHaveAttribute('src', 'https://files.test.invalid/old-logo.png');
  expect(fixture.reviewConfirmations).toHaveLength(0);
  expect(fixture.profile.lastReviewedAt).toBeNull();
});

test('a pending photo save cannot pull the owner back after they navigate to another section', async ({
  page,
}) => {
  const fixture = await fixtures(page, { signedIn: true, owned: true });
  let finishUpload: (() => void) | undefined;
  const uploaded = new Promise<void>((resolve) => {
    finishUpload = resolve;
  });
  await page.route(
    '**/api/profile/upload?listingId=public-business-id',
    async (route) => {
      await uploaded;
      await route.fulfill({
        json: {
          success: true,
          data: {
            id: listingId,
            primaryImageCdn: fixture.profile.primaryImageCdn,
          },
        },
      });
    }
  );
  await page.goto(`/account/profile/images?listingId=${listingId}`);
  await page
    .locator('#images_primary')
    .setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: image });
  const uploadRequest = page.waitForRequest(
    (request) => new URL(request.url()).pathname === '/api/profile/upload'
  );
  await page
    .getByRole('button', { name: 'Save and continue', exact: true })
    .click();
  expect(
    new URL((await uploadRequest).url()).searchParams.get('listingId')
  ).toBe(listingId);
  await page.getByRole('link', { name: '2. Description', exact: true }).click();
  await expectWizard(page, 2);
  const uploadResponse = page.waitForResponse(
    (response) => new URL(response.url()).pathname === '/api/profile/upload'
  );
  const refetchedProfile = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      url.pathname === '/api/getProfile' &&
      url.searchParams.get('listingId') === listingId
    );
  });
  finishUpload?.();
  await uploadResponse;
  await (await refetchedProfile).finished();
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => resolve(null)))
  );
  await expectWizard(page, 2);
  await expect(page).toHaveURL(
    new RegExp(`/account/profile/desc\\?listingId=${listingId}$`)
  );
  expect(fixture.reviewConfirmations).toHaveLength(0);
});

for (const wrongReviewState of [false, true]) {
  test(`unavailable or wrong-business review state disables final confirmation (${wrongReviewState})`, async ({
    page,
  }) => {
    const fixture = await fixtures(page, {
      signedIn: true,
      owned: true,
      refreshState: 'active',
      reviewStateFailure: !wrongReviewState,
      wrongReviewState,
    });
    await page.goto(`${reviewPath}&complete=1&confirmed=1`);
    await expect(applicationAlerts(page)).toContainText(
      'Could not load the review status for this business.'
    );
    await expect(
      page.getByRole('button', {
        name: 'Confirm business information',
        exact: true,
      })
    ).toBeDisabled();
    await expect(
      page.getByRole('checkbox', { name: /I reviewed this business/ })
    ).toBeDisabled();
    await expect(
      page.getByRole('heading', {
        name: 'Your review is complete',
        exact: true,
      })
    ).toHaveCount(0);
    expect(fixture.reviewConfirmations).toHaveLength(0);
    if (!wrongReviewState) {
      fixture.restoreReviewStatus();
      await page
        .getByRole('button', { name: 'Reload review status', exact: true })
        .click();
      await expect(
        page.getByRole('checkbox', { name: /I reviewed this business/ })
      ).toBeEnabled();
      await confirmReview(page);
      expect(fixture.reviewConfirmations).toHaveLength(1);
    }
  });
}

test('a held cycle stays visible throughout the wizard and ends only with explicit confirmation', async ({
  page,
}) => {
  const fixture = await fixtures(page, {
    signedIn: true,
    owned: true,
    refreshState: 'held',
  });
  await page.goto(reviewPath);
  for (const [index, [, label]] of wizardSteps.entries()) {
    if (index > 0)
      await page
        .getByRole('link', { name: `${index + 1}. ${label}`, exact: true })
        .click();
    await expectWizard(page, index + 1);
    await expect(
      page.getByRole('complementary', { name: 'Review status', exact: true })
    ).toContainText('This hold does not count as ignoring the review.');
  }
  await page
    .getByRole('button', { name: 'Continue to confirmation', exact: true })
    .click();
  expect(fixture.profile.lastReviewedAt).toBeNull();
  expect(fixture.reviewConfirmations).toHaveLength(0);
  await confirmReview(page);
  expect(fixture.reviewConfirmations[0].cycleId).toBe('review-cycle');
  expect(fixture.profile.active).toBe(true);
  expect(fixture.profile.addressPostalCode).toBe('33138');
  expect(fixture.writes).toHaveLength(0);
});

test('multiple managed business tabs and saves keep their own scope without changing the active identity', async ({
  page,
}) => {
  const fixture = await fixtures(page, { signedIn: true, owned: true });
  const otherId = 'second-business';
  const otherProfile = {
    ...fixture.profile,
    id: otherId,
    name: 'Other Managed Business',
    email: 'hello@other-business.test',
    descriptions: { details: 'Other business introduction' },
  };
  const otherWrites: Record<string, unknown>[] = [];
  await page.route('**/api/getProfile?listingId=second-business', (route) =>
    route.fulfill({ json: { success: true, data: otherProfile } })
  );
  await page.route(
    '**/api/listings/review?profileId=second-business',
    (route) =>
      route.fulfill({
        json: {
          profileId: otherId,
          lastReviewedAt: null,
          zipVerified: true,
          primaryPhotoSaved: true,
          remindersOptedOut: false,
          cycle: null,
        },
      })
  );
  await page.route(
    '**/api/profile/saveDesc?listingId=second-business',
    async (route) => {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      otherWrites.push(body);
      otherProfile.descriptions.details = String(body.details);
      await route.fulfill({ json: { success: true } });
    }
  );
  await page.goto(`/account/profile/desc?listingId=${otherId}`);
  await expectWizard(page, 2, 'Other Managed Business');
  for (const [index, [key, label]] of wizardSteps.entries()) {
    await expect(
      page
        .getByRole('navigation', { name: 'Listing review', exact: true })
        .getByRole('link', { name: `${index + 1}. ${label}`, exact: true })
    ).toHaveAttribute('href', `/account/profile/${key}?listingId=${otherId}`);
  }
  await page
    .getByLabel('About this business', { exact: true })
    .fill('Only the second business changes');
  await page
    .getByRole('button', { name: 'Save and continue', exact: true })
    .click();
  await expectWizard(page, 3, 'Other Managed Business');
  await page.goto(reviewPath);
  await expectWizard(page, 1);
  await page.getByRole('link', { name: '2. Description', exact: true }).click();
  await expect(
    page.getByLabel('About this business', { exact: true })
  ).toHaveValue('Our existing description');
  expect(otherWrites).toEqual([
    { details: 'Only the second business changes' },
  ]);
  expect(fixture.writes).toHaveLength(0);
  expect(fixture.switches).toHaveLength(0);
  expect(fixture.reviewConfirmations).toHaveLength(0);
});

test('the ordinary personal address editor can still save without a ZIP', async ({
  page,
}) => {
  const fixture = await fixtures(page, { signedIn: true, owned: true });
  const business = structuredClone(fixture.profile);
  const personalProfile = {
    ...fixture.profile,
    id: 'personal-id',
    userId: 'review-account',
    name: 'Ana Person',
    email: accountEmail,
    addressPostalCode: null,
    geo: null,
  };
  const writes: Array<{ url: string; body: Record<string, unknown> }> = [];
  await page.route(
    (url) =>
      url.pathname === '/api/getProfile' && !url.searchParams.has('listingId'),
    (route) => route.fulfill({ json: { success: true, data: personalProfile } })
  );
  await page.route('**/api/profile/saveAddress', async (route) => {
    writes.push({
      url: route.request().url(),
      body: route.request().postDataJSON(),
    });
    await route.fulfill({ json: { success: true } });
  });
  await page.goto('/account/profile/address');
  await expect(
    page.getByRole('heading', {
      name: 'Profile - Edit Address and Geolocation',
      exact: true,
    })
  ).toBeVisible();
  await expect(page.locator('#zipcode')).toHaveValue('');
  await expect(page.locator('#zipcode')).not.toHaveAttribute('required');
  await page.getByRole('button', { name: 'Save Changes', exact: true }).click();
  await expect(
    page.getByText('Profile updated successfully!', { exact: true }).first()
  ).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(new URL(writes[0].url).searchParams.has('listingId')).toBe(false);
  expect(writes[0].body.primary_address).toMatchObject({ zipcode: '' });
  expect(fixture.profile).toEqual(business);
  expect(fixture.reviewConfirmations).toHaveLength(0);
});

test('ordinary personal editors keep their existing frame, controls and unscoped save behavior', async ({
  page,
}) => {
  const fixture = await fixtures(page, { signedIn: true, owned: true });
  const personalProfile = {
    ...fixture.profile,
    id: 'personal-id',
    userId: 'review-account',
    name: 'Ana Person',
    email: accountEmail,
    descriptions: { details: 'My personal introduction' },
    pronouns: { sheher: true },
    primaryImageCdn: null,
    images: {},
  };
  const writes: Record<string, unknown>[] = [];
  await page.route('**/api/profile/switch', (route) =>
    route.fulfill({
      json: {
        data: [{ ...personalProfile, isPersonal: true, role: 'owner' }],
        activeProfileId: 'personal-id',
        pendingInvitations: [],
      },
    })
  );
  await page.route(
    (url) =>
      url.pathname === '/api/getProfile' && !url.searchParams.has('listingId'),
    (route) => route.fulfill({ json: { success: true, data: personalProfile } })
  );
  await page.route('**/api/profile/saveDesc', async (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    writes.push(body);
    personalProfile.descriptions.details = String(body.details);
    await route.fulfill({ json: { success: true } });
  });
  const titles = [
    'Profile - Edit Address and Geolocation',
    'Profile - Edit Description',
    'Profile - Edit Categories',
    'Profile - Edit Contact Info',
    'Profile - Edit Links and Socials',
    'Profile - Edit Images',
  ];
  for (const [index, [key]] of wizardSteps.entries()) {
    await page.goto(`/account/profile/${key}`);
    await expect(
      page.getByRole('heading', { name: titles[index], exact: true })
    ).toBeVisible();
    await expect(
      page.getByRole('navigation', { name: 'Listing review', exact: true })
    ).toHaveCount(0);
    const save = page.getByRole('button', {
      name: 'Save Changes',
      exact: true,
    });
    await expect(save).toBeVisible();
    expect(
      await save.evaluate(
        (element) => getComputedStyle(element).backgroundColor
      )
    ).not.toBe('rgb(242, 132, 68)');
    if (key === 'contact') {
      await expect(
        page.getByLabel('Pana account email', { exact: true })
      ).toHaveValue(accountEmail);
      await expect(
        page.getByLabel('Pana account email', { exact: true })
      ).toBeDisabled();
    }
    if (key === 'images') {
      await expect(page.locator('#images_primary')).toHaveAttribute(
        'aria-required',
        'false'
      );
      await expect(page.locator('#primary-photo-requirement')).toHaveCount(0);
    }
  }
  await page.goto('/account/profile/desc');
  await page
    .getByLabel('Details', { exact: true })
    .fill('Only my personal introduction changes');
  await page.getByRole('button', { name: 'Save Changes', exact: true }).click();
  await expect(
    page.getByText('Profile updated successfully!', { exact: true })
  ).toBeVisible();
  await expect(page).toHaveURL(/\/account\/profile\/desc$/);
  expect(writes).toHaveLength(1);
  expect(writes[0].details).toBe('Only my personal introduction changes');
  expect(
    (fixture.profile.descriptions as Record<string, unknown>).details
  ).toBe('Our existing description');
  expect(fixture.reviewConfirmations).toHaveLength(0);
});

test('ordinary personal photo drafts can still save a gallery without a primary or review response metadata', async ({
  page,
}) => {
  const fixture = await fixtures(page, { signedIn: true, owned: true });
  const business = structuredClone(fixture.profile);
  const personal = {
    ...fixture.profile,
    id: 'personal-id',
    userId: 'review-account',
    name: 'Ana Person',
    primaryImageCdn: null,
    images: {},
  };
  await page.route(
    (url) =>
      url.pathname === '/api/getProfile' && !url.searchParams.has('listingId'),
    (route) => route.fulfill({ json: { success: true, data: personal } })
  );
  const uploads: string[] = [];
  await page.route('**/api/profile/upload', (route) => {
    uploads.push(route.request().url());
    return route.fulfill({ json: { success: true } });
  });
  await page.goto('/account/profile/images');
  await page.locator('#images_gallery1').setInputFiles({
    name: 'gallery.png',
    mimeType: 'image/png',
    buffer: image,
  });
  await page.getByRole('button', { name: 'Save Changes', exact: true }).click();
  await expect(
    page.getByText('Images uploaded successfully!', { exact: true })
  ).toBeVisible();
  await expect(page).toHaveURL('/account/profile/images');
  expect(uploads).toHaveLength(1);
  expect(new URL(uploads[0]).searchParams.has('listingId')).toBe(false);
  expect(personal.primaryImageCdn).toBeNull();
  expect(fixture.profile).toEqual(business);
  expect(fixture.reviewConfirmations).toHaveLength(0);
});

for (const viewport of [
  { width: 1280, height: 900, label: 'desktop' },
  { width: 390, height: 844, label: 'mobile' },
  { width: 320, height: 720, label: 'narrow-mobile' },
]) {
  test(`actual ${viewport.label} location entry shows choices first and only the selected mode fields`, async ({
    page,
  }) => {
    const fixture = await fixtures(page, {
      signedIn: true,
      owned: true,
      zip: null,
    });
    const before = structuredClone(fixture.profile);
    await page.setViewportSize(viewport);
    await page.goto(locationPath);
    await expectWizard(page, 1);
    await page.evaluate(() => document.fonts.ready);
    const choices = page.getByRole('group', {
      name: 'How can people find this business?',
      exact: true,
    });
    await expect(choices.getByRole('radio')).toHaveCount(3);
    await expect(choices.getByRole('radio', { checked: true })).toHaveCount(0);
    await expect(page.locator('#zipcode')).toHaveCount(0);
    await expect(
      page.locator('#address_form').getByRole('textbox')
    ).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(
      page.getByRole('button', { name: /^Switch account/ })
    ).toHaveAttribute('aria-expanded', 'false');
    await choices.evaluate((element) =>
      element.scrollIntoView({ block: 'center' })
    );
    await page.screenshot({
      path: test.info().outputPath(`location-choices-${viewport.label}.png`),
      fullPage: viewport.label === 'desktop',
      animations: 'disabled',
    });
    for (const [mode, label] of [
      ['storefront', 'Public visiting address'],
      ['online', 'Online business, without a public storefront'],
      ['mobile', 'Mobile or by appointment, without a public address'],
    ] as const) {
      await choices.getByRole('radio', { name: label, exact: true }).click();
      const zip = page.locator('#zipcode');
      await expect(zip).toHaveValue('');
      await expect(zip).toHaveAttribute('required', '');
      await expect(zip).toHaveAttribute(
        'placeholder',
        'Enter a five-digit US ZIP'
      );
      expect((await choices.boundingBox())!.y).toBeLessThan(
        (await zip.boundingBox())!.y
      );
      if (mode === 'storefront') {
        await expect(
          page.getByRole('textbox', { name: 'Street address', exact: true })
        ).toBeVisible();
        await expect(
          page.getByRole('textbox', { name: 'Street address', exact: true })
        ).toHaveAttribute('required', '');
      } else {
        await expect(
          page.locator('#address_form').getByRole('textbox')
        ).toHaveCount(1);
        await expect(
          page.getByLabel('Street address', { exact: true })
        ).toBeHidden();
      }
      const next = page.locator('#address_form button[type="submit"]');
      expect((await next.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(
        await next.evaluate(
          (element) => getComputedStyle(element).backgroundColor
        )
      ).toBe('rgb(242, 132, 68)');
      expect(
        await page
          .getByRole('main')
          .evaluate((element) => getComputedStyle(element).backgroundColor)
      ).toBe('rgb(255, 247, 236)');
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth
        )
      ).toBe(true);
      await page.keyboard.press('Escape');
      await choices.evaluate((element) =>
        element.scrollIntoView({ block: 'center' })
      );
      await page.screenshot({
        path: test
          .info()
          .outputPath(
            `location-${mode}-${viewport.label}-${viewport.label === 'desktop' ? 'full' : 'top'}.png`
          ),
        fullPage: viewport.label === 'desktop',
        animations: 'disabled',
      });
      if (mode === 'storefront' && viewport.label !== 'desktop') {
        await page
          .locator('#street1')
          .evaluate((element) => element.scrollIntoView({ block: 'center' }));
        await page.screenshot({
          path: test
            .info()
            .outputPath(`location-storefront-${viewport.label}-street.png`),
          animations: 'disabled',
        });
      }
      await zip.evaluate((element) =>
        element.scrollIntoView({ block: 'center' })
      );
      await zip.focus();
      await page.screenshot({
        path: test.info().outputPath(`location-${mode}-${viewport.label}.png`),
      });
    }
    await choices
      .getByRole('radio', {
        name: 'Online business, without a public storefront',
        exact: true,
      })
      .click();
    const zip = page.locator('#zipcode');
    await zip.fill('00000');
    await page
      .getByRole('button', { name: 'Save ZIP and continue', exact: true })
      .click();
    await expect(page.locator('#address-save-error')).toContainText(
      'could not recognize that US ZIP'
    );
    await expect(zip).toBeFocused();
    await expect(zip).toHaveAttribute('aria-invalid', 'true');
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth
      )
    ).toBe(true);
    await page.screenshot({
      path: test.info().outputPath(`location-${viewport.label}-error.png`),
    });
    expect(fixture.profile).toEqual(before);
    expect(fixture.reviewConfirmations).toHaveLength(0);
  });
}

for (const viewport of [
  { width: 1280, height: 900, label: 'desktop' },
  { width: 390, height: 844, label: 'mobile' },
  { width: 320, height: 720, label: 'narrow-mobile' },
]) {
  test.describe(`Wizard at ${viewport.label} size`, () => {
    test.use({
      hasTouch: viewport.label !== 'desktop',
      isMobile: viewport.label !== 'desktop',
    });
    test(`actual ${viewport.label} wizard screens use the site palette, touch-sized pills and readable actions`, async ({
      page,
    }) => {
      const fixture = await fixtures(page, {
        signedIn: true,
        owned: true,
        refreshState: 'held',
      });
      await page.setViewportSize(viewport);
      await page.goto(reviewPath);
      for (const [index, [key, label]] of wizardSteps.entries()) {
        if (index > 0) {
          const pill = page.getByRole('link', {
            name: `${index + 1}. ${label}`,
            exact: true,
          });
          if (viewport.label === 'desktop') await pill.click();
          else await pill.tap();
        }
        await expectWizard(page, index + 1);
        await page.evaluate(() => document.fonts.ready);
        if (process.env.LISTING_REVIEW_VISUAL_FONT) {
          expect(
            await page.evaluate(() =>
              Array.from(document.fonts).some(
                (face) =>
                  face.family.replace(/["']/g, '') === 'Nunito' &&
                  face.status === 'loaded'
              )
            )
          ).toBe(true);
        }
        const main = page.getByRole('main');
        expect(
          await main.evaluate(
            (element) => getComputedStyle(element).backgroundColor
          )
        ).toBe('rgb(255, 247, 236)');
        const current = page
          .getByRole('navigation', { name: 'Listing review', exact: true })
          .locator('[aria-current="step"]');
        expect(
          await current.evaluate(
            (element) => getComputedStyle(element).backgroundColor
          )
        ).toBe('rgb(48, 62, 140)');
        for (const pill of await page
          .getByRole('navigation', { name: 'Listing review', exact: true })
          .getByRole('link')
          .all()) {
          expect((await pill.boundingBox())?.height).toBeGreaterThanOrEqual(44);
        }
        const primary = page.locator('main form button[type="submit"]');
        expect((await primary.boundingBox())?.height).toBeGreaterThanOrEqual(
          44
        );
        expect(
          await primary.evaluate(
            (element) => getComputedStyle(element).backgroundColor
          )
        ).toBe('rgb(242, 132, 68)');
        expect(
          await primary.evaluate((element) => getComputedStyle(element).color)
        ).toBe('rgb(17, 13, 13)');
        if (viewport.label === 'mobile') {
          await page.keyboard.press('Escape');
          await page.evaluate(() => window.scrollTo(0, 0));
          await page.screenshot({
            path: test.info().outputPath(`wizard-${key}-mobile-top.png`),
          });
        }
        await expectReviewFooter(page);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= window.innerWidth
          )
        ).toBe(true);
        await page.screenshot({
          path: test.info().outputPath(`wizard-${key}-${viewport.label}.png`),
          fullPage: viewport.label === 'desktop',
        });
      }
      const next = page.getByRole('button', {
        name: 'Continue to confirmation',
        exact: true,
      });
      if (viewport.label === 'desktop') await next.click();
      else await next.tap();
      await expect(
        page.getByText('Final check', { exact: true })
      ).toBeVisible();
      await page.screenshot({
        path: test.info().outputPath(`wizard-confirm-${viewport.label}.png`),
        fullPage: viewport.label === 'desktop',
      });
      expect(fixture.writes).toHaveLength(0);
      expect(fixture.reviewConfirmations).toHaveLength(0);
    });
  });
}

test('a signed-out final-check link returns to that same check without claiming or confirming on sign-in', async ({
  page,
}) => {
  const fixture = await fixtures(page, { owned: true, refreshState: 'active' });
  const path = `${reviewPath}&complete=1&confirmed=1`;
  await page.goto(path);
  const signIn = page.getByRole('link', {
    name: 'Sign in to continue',
    exact: true,
  });
  await expect(signIn).toBeVisible();
  expect(
    new URL(
      (await signIn.getAttribute('href')) ?? '',
      'http://fixture.test'
    ).searchParams.get('callbackUrl')
  ).toBe(path);
  fixture.signIn();
  await page.goto(path);
  await expect(page.getByText('Final check', { exact: true })).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Your review is complete', exact: true })
  ).toHaveCount(0);
  await expect(
    page.getByRole('button', {
      name: 'Confirm business information',
      exact: true,
    })
  ).toBeDisabled();
  expect(fixture.reviewConfirmations).toHaveLength(0);
  expect(fixture.claims).toHaveLength(0);
  expect(fixture.profile.lastReviewedAt).toBeNull();
});

test('a long business name and final controls fit a narrow mobile screen, including dark theme', async ({
  page,
}) => {
  const fixture = await fixtures(page, {
    signedIn: true,
    owned: true,
    refreshState: 'active',
  });
  const longName =
    'A very long neighborhood business name with a singlelongunbrokensyntheticwordforlayout';
  fixture.profile.name = longName;
  await page.setViewportSize({ width: 320, height: 720 });
  await page.addInitScript(() => localStorage.setItem('theme', 'dark'));
  await page.goto(reviewPath);
  await expectWizard(page, 1, longName);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth
    )
  ).toBe(true);
  await page.screenshot({
    path: test.info().outputPath('wizard-narrow-dark-mobile-top.png'),
  });
  await page.getByRole('link', { name: '6. Photos', exact: true }).click();
  await page
    .getByRole('button', { name: 'Continue to confirmation', exact: true })
    .click();
  const confirmation = page.getByRole('button', {
    name: 'Confirm business information',
    exact: true,
  });
  await expect(confirmation).toBeVisible();
  expect((await confirmation.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth
    )
  ).toBe(true);
  await confirmation.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: test.info().outputPath('wizard-narrow-dark-mobile.png'),
  });
  expect(fixture.reviewConfirmations).toHaveLength(0);
});
