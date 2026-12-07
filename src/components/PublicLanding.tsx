import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, Calendar, CheckCircle2, Languages, Search, Users } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { SUPPORTED_TRANSLATION_LANGUAGES } from '../shared/aiValidation';
import {
  addDaysIsoSafe,
  calculateBookingTotal,
  calculateNights,
  formatCurrencyINR,
  isValidIsoDate,
  validateBookingDateRange,
} from '../shared/rules';
import type { Hotel, RoomType, User } from '../shared/types';
import type { PublicSection } from './Layout';
import { IsoComplianceLandingSection, IsoCompliancePage } from './IsoComplianceSection';
import { SafeImage } from './SafeImage';

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysIso(base: string, days: number): string {
  return addDaysIsoSafe(base, days, todayIso());
}

export function PublicSite({
  section,
  setSection,
  selectedHotel,
  setSelectedHotel,
  selectedRoomType,
  setSelectedRoomType,
  currentUser,
  token,
  notify,
  onRequireAuth,
  onBookingComplete,
}: {
  section: PublicSection;
  setSection: (s: PublicSection) => void;
  selectedHotel: Hotel | null;
  setSelectedHotel: (h: Hotel | null) => void;
  selectedRoomType: RoomType | null;
  setSelectedRoomType: (rt: RoomType | null) => void;
  currentUser: User | null;
  token: string | null;
  notify: (kind: 'success' | 'error' | 'info', msg: string) => void;
  onRequireAuth: () => void;
  onBookingComplete: () => void;
}) {
  const today = todayIso();
  const [cityFilter, setCityFilter] = useState('');
  const [checkIn, setCheckIn] = useState(today);
  const [checkOut, setCheckOut] = useState(addDaysIso(today, 2));
  const [guests, setGuests] = useState(2);

  const [featuredHotels, setFeaturedHotels] = useState<Hotel[]>([]);
  const [cities, setCities] = useState<string[]>([]);
  const [searchResults, setSearchResults] = useState<Hotel[]>([]);
  const [loadingList, setLoadingList] = useState(true);

  const [roomTypes, setRoomTypes] = useState<RoomType[]>([]);
  const [specialRequests, setSpecialRequests] = useState('');
  const [submittingBooking, setSubmittingBooking] = useState(false);
  const [targetLang, setTargetLang] = useState('Hindi');
  const [translatingProperty, setTranslatingProperty] = useState(false);
  const [translatedLang, setTranslatedLang] = useState<string | null>(null);
  const [translatedCopy, setTranslatedCopy] = useState<Record<string, string>>({});

  // Partner property application state
  const [pName, setPName] = useState('');
  const [pCity, setPCity] = useState('');
  const [pAddress, setPAddress] = useState('');
  const [pStar, setPStar] = useState('4');
  const [pPhone, setPPhone] = useState('');
  const [pEmail, setPEmail] = useState('');
  const [pDesc, setPDesc] = useState('');
  const [submittingPartner, setSubmittingPartner] = useState(false);
  const [partnerSubmittedName, setPartnerSubmittedName] = useState<string | null>(null);

  const hasSearchedRef = useRef(false);

  async function loadFeatured() {
    setLoadingList(true);
    try {
      const res = await apiRequest<{ hotels?: Hotel[]; cities?: string[] }>('/api/public/landing');
      setFeaturedHotels(Array.isArray(res.hotels) ? res.hotels : []);
      setCities(Array.isArray(res.cities) ? res.cities : []);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load hotels.');
    } finally {
      setLoadingList(false);
    }
  }

  async function runHotelSearch(targetCity = cityFilter, targetIn = checkIn, targetOut = checkOut, targetGuests = guests) {
    const safeIn = isValidIsoDate(targetIn) && targetIn >= today ? targetIn : today;
    const safeOut =
      isValidIsoDate(targetOut) && targetOut > safeIn ? targetOut : addDaysIso(safeIn, 2);
    const safeGuests = Math.max(1, Math.min(12, Math.trunc(Number(targetGuests)) || 1));

    if (safeIn !== checkIn) setCheckIn(safeIn);
    if (safeOut !== checkOut) setCheckOut(safeOut);
    if (safeGuests !== guests) setGuests(safeGuests);

    hasSearchedRef.current = true;
    setLoadingList(true);
    try {
      const params = new URLSearchParams({
        city: targetCity,
        check_in: safeIn,
        check_out: safeOut,
        guests: String(safeGuests),
      });
      const res = await apiRequest<{
        hotels?: Hotel[];
        cities?: string[];
        filters?: { check_in: string; check_out: string; guests: number };
      }>(`/api/hotels?${params.toString()}`);
      setSearchResults(Array.isArray(res.hotels) ? res.hotels : []);
      setCities(Array.isArray(res.cities) ? res.cities : []);
      if (res.filters) {
        setCheckIn(res.filters.check_in);
        setCheckOut(res.filters.check_out);
        setGuests(res.filters.guests);
      }
      setSection('hotels');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Hotel search failed.');
    } finally {
      setLoadingList(false);
    }
  }

  async function openHotelDetail(hotelId: number, targetIn = checkIn, targetOut = checkOut, targetGuests = guests) {
    const safeIn = isValidIsoDate(targetIn) && targetIn >= today ? targetIn : today;
    const safeOut =
      isValidIsoDate(targetOut) && targetOut > safeIn ? targetOut : addDaysIso(safeIn, 2);
    const safeGuests = Math.max(1, Math.min(12, Math.trunc(Number(targetGuests)) || 1));

    setLoadingList(true);
    try {
      const params = new URLSearchParams({
        check_in: safeIn,
        check_out: safeOut,
        guests: String(safeGuests),
      });
      const res = await apiRequest<{
        hotel: Hotel;
        roomTypes?: RoomType[];
        check_in: string;
        check_out: string;
        guests: number;
      }>(`/api/hotels/${hotelId}?${params.toString()}`);
      setSelectedHotel(res.hotel);
      setRoomTypes(Array.isArray(res.roomTypes) ? res.roomTypes : []);
      setTranslatedLang(null);
      setTranslatedCopy({});
      setCheckIn(res.check_in);
      setCheckOut(res.check_out);
      setGuests(res.guests);
      setSection('hotel-detail');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load property details.');
    } finally {
      setLoadingList(false);
    }
  }

  useEffect(() => {
    loadFeatured();
  }, []);

  useEffect(() => {
    if (section === 'hotels' && !hasSearchedRef.current) {
      runHotelSearch();
    }
  }, [section]);

  function handleDateChange(newIn: string) {
    if (!newIn) {
      setCheckIn(today);
      if (checkOut <= today) {
        setCheckOut(addDaysIso(today, 1));
      }
      return;
    }
    setCheckIn(newIn);
    if (isValidIsoDate(newIn) && (!isValidIsoDate(checkOut) || checkOut <= newIn)) {
      setCheckOut(addDaysIso(newIn, 1));
    }
  }

  async function handleSubmitBooking(e: FormEvent) {
    e.preventDefault();
    if (!selectedHotel || !selectedRoomType) return;
    const dateErr = validateBookingDateRange(checkIn, checkOut, todayIso());
    if (dateErr) {
      notify('error', dateErr);
      return;
    }
    if (!currentUser || !token) {
      notify('info', 'Please sign in with a Guest account to complete your reservation.');
      onRequireAuth();
      return;
    }
    if (currentUser.role !== 'guest') {
      notify('error', 'Only Guest accounts can place bookings. Sign in as a Guest.');
      return;
    }

    setSubmittingBooking(true);
    try {
      const res = await apiRequest<{ booking_code: string; room_number: string }>('/api/guest/bookings', {
        method: 'POST',
        token,
        body: {
          hotel_id: selectedHotel.id,
          room_type_id: selectedRoomType.id,
          check_in_date: checkIn,
          check_out_date: checkOut,
          num_guests: guests,
          special_requests: specialRequests,
        },
      });
      notify('success', `Reservation ${res.booking_code} submitted for Room ${res.room_number}.`);
      setSpecialRequests('');
      onBookingComplete();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to complete booking.');
    } finally {
      setSubmittingBooking(false);
    }
  }

  async function handlePartnerSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmittingPartner(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/public/hotel-applications', {
        method: 'POST',
        body: {
          name: pName,
          city: pCity,
          address: pAddress,
          star_rating: Number(pStar),
          phone: pPhone,
          email: pEmail,
          description: pDesc,
        },
      });
      notify('success', res.message);
      setPartnerSubmittedName(pName.trim());
      setPName('');
      setPCity('');
      setPAddress('');
      setPStar('4');
      setPPhone('');
      setPEmail('');
      setPDesc('');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to submit property application.');
    } finally {
      setSubmittingPartner(false);
    }
  }

  // ===========================================================================
  // DEDICATED ISO STANDARDS & QUALITY COMPLIANCE VIEW
  // ===========================================================================
  if (section === 'compliance') {
    return <IsoCompliancePage onBackHome={() => setSection('landing')} />;
  }

  // ===========================================================================
  // PARTNER PROPERTY APPLICATION VIEW
  // ===========================================================================
  if (section === 'partner') {
    return (
      <div className="max-w-3xl mx-auto px-6 py-12 space-y-6">
        <button
          type="button"
          onClick={() => {
            setPartnerSubmittedName(null);
            setSection('landing');
          }}
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Home
        </button>

        <div className="bg-white border border-slate-200 rounded-2xl p-8 space-y-6">
          <div>
            <p className="text-xs font-semibold text-teal-700">Partner Property Onboarding</p>
            <h1 className="text-2xl font-bold text-slate-900 mt-1">List Your Hotel on StayEase</h1>
            <p className="text-sm text-slate-600 mt-2">
              Submit your property details for Platform Admin verification. Once approved, your assigned Hotel Manager can configure room categories, rates, and housekeeping staff.
            </p>
          </div>

          {partnerSubmittedName ? (
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-6 space-y-3">
              <div className="flex items-center gap-2 text-emerald-800 font-bold text-base">
                <CheckCircle2 className="w-5 h-5" aria-hidden="true" /> Application Received
              </div>
              <p className="text-sm text-emerald-900">
                <span className="font-semibold">{partnerSubmittedName}</span> has been queued as{' '}
                <span className="font-semibold">Pending</span> for Platform Admin approval.
              </p>
              <div className="flex flex-wrap gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setPartnerSubmittedName(null)}
                  className="px-4 py-2 text-xs font-semibold text-emerald-900 border border-emerald-300 rounded-lg hover:bg-emerald-100 cursor-pointer"
                >
                  Submit Another Property
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPartnerSubmittedName(null);
                    setSection('hotels');
                  }}
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
                >
                  Browse Active Hotels
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handlePartnerSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="partner-name" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Property Name
                  </label>
                  <input
                    id="partner-name"
                    type="text"
                    required
                    minLength={3}
                    value={pName}
                    onChange={(e) => setPName(e.target.value)}
                    placeholder="e.g. Bayview Boutique Suites"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="partner-city" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    City
                  </label>
                  <input
                    id="partner-city"
                    type="text"
                    required
                    minLength={2}
                    value={pCity}
                    onChange={(e) => setPCity(e.target.value)}
                    placeholder="e.g. Kochi"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label htmlFor="partner-address" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Street Address
                  </label>
                  <input
                    id="partner-address"
                    type="text"
                    required
                    minLength={5}
                    value={pAddress}
                    onChange={(e) => setPAddress(e.target.value)}
                    placeholder="Full street address"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="partner-star" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Star Rating
                  </label>
                  <select
                    id="partner-star"
                    value={pStar}
                    onChange={(e) => setPStar(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    {[5, 4, 3, 2, 1].map((s) => (
                      <option key={s} value={s}>
                        {s} Star
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="partner-phone" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Front Desk Phone
                  </label>
                  <input
                    id="partner-phone"
                    type="text"
                    required
                    value={pPhone}
                    onChange={(e) => setPPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="partner-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Official Contact Email
                  </label>
                  <input
                    id="partner-email"
                    type="email"
                    required
                    value={pEmail}
                    onChange={(e) => setPEmail(e.target.value)}
                    placeholder="desk@property.com"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="partner-desc" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Property Description
                </label>
                <textarea
                  id="partner-desc"
                  rows={3}
                  value={pDesc}
                  onChange={(e) => setPDesc(e.target.value)}
                  placeholder="Describe signature rooms, location highlights, and guest amenities..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <button
                type="submit"
                disabled={submittingPartner}
                className="w-full py-3 px-6 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                {submittingPartner ? 'Submitting Application...' : 'Submit Property for Admin Approval'}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  // ===========================================================================
  // BOOKING CHECKOUT VIEW
  // ===========================================================================
  if (section === 'book' && selectedHotel && selectedRoomType) {
    const nights = Math.max(1, calculateNights(checkIn, checkOut));
    const total = calculateBookingTotal(selectedRoomType.base_price, nights);

    return (
      <div className="max-w-5xl mx-auto px-6 py-10">
        <button
          type="button"
          onClick={() => setSection('hotel-detail')}
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900 mb-6 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" /> Back to {selectedHotel.name}
        </button>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <form onSubmit={handleSubmitBooking} className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
            <div>
              <h1 className="text-2xl font-bold text-slate-900">Confirm Your Reservation</h1>
              <p className="text-sm text-slate-600 mt-1">
                Rooms are allocated atomically during submission so dates are locked immediately.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="book-in" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Check-In Date
                </label>
                <input
                  id="book-in"
                  type="date"
                  min={today}
                  value={checkIn}
                  onChange={(e) => handleDateChange(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                  required
                />
              </div>
              <div>
                <label htmlFor="book-out" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Check-Out Date
                </label>
                <input
                  id="book-out"
                  type="date"
                  min={addDaysIso(checkIn, 1)}
                  value={checkOut}
                  onChange={(e) => setCheckOut(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                  required
                />
              </div>
              <div>
                <label htmlFor="book-guests" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Guests (Max {selectedRoomType.capacity})
                </label>
                <input
                  id="book-guests"
                  type="number"
                  min={1}
                  max={selectedRoomType.capacity}
                  value={guests}
                  onChange={(e) => setGuests(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
                  required
                />
              </div>
            </div>

            <div>
              <label htmlFor="book-requests" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Special Requests (Optional)
              </label>
              <textarea
                id="book-requests"
                rows={3}
                value={specialRequests}
                onChange={(e) => setSpecialRequests(e.target.value)}
                placeholder="Late arrival, quiet floor, dietary preferences..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            {!currentUser && (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-700">
                Sign in with a Guest account before confirming. Your selected dates and room will remain ready.
              </div>
            )}

            <button
              type="submit"
              disabled={submittingBooking}
              className="w-full py-3 px-6 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
            >
              {submittingBooking
                ? 'Confirming Reservation...'
                : currentUser
                ? 'Confirm & Reserve Room'
                : 'Sign In as Guest to Reserve'}
            </button>
          </form>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <SafeImage src={selectedRoomType.image_url} alt={selectedRoomType.name} className="w-full h-48 object-cover" />
            <div className="p-6">
              <div className="text-xs font-medium text-teal-700">
                {selectedHotel.name} · {selectedHotel.city}
              </div>
              <h2 className="text-lg font-bold text-slate-900 mt-1">{selectedRoomType.name}</h2>
              <p className="text-xs text-slate-600 mt-1">{selectedRoomType.bed_type} · {selectedRoomType.amenities}</p>

              <div className="border-t border-b border-slate-200 py-4 my-4 space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-slate-600">Nightly Rate</span>
                  <span className="font-mono-num font-semibold">{formatCurrencyINR(selectedRoomType.base_price)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Stay Duration</span>
                  <span className="font-mono-num font-semibold">{nights} Night{nights !== 1 ? 's' : ''}</span>
                </div>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-900">Estimated Total</span>
                <span className="text-2xl font-bold text-blue-700 font-mono-num">{formatCurrencyINR(total)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ===========================================================================
  // HOTEL DETAIL & ROOM AVAILABILITY VIEW
  // ===========================================================================
  if (section === 'hotel-detail' && selectedHotel) {
    const nights = Math.max(1, calculateNights(checkIn, checkOut));

    return (
      <div className="max-w-7xl mx-auto px-6 py-10 space-y-8">
        <button
          type="button"
          onClick={() => setSection('hotels')}
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Available Properties
        </button>

        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-5">
            <SafeImage
              src={selectedHotel.image_url}
              alt={selectedHotel.name}
              className="w-full h-64 lg:h-full object-cover"
            />
          </div>
          <div className="lg:col-span-7 p-8 flex flex-col justify-between">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs font-medium text-slate-500">
                  {selectedHotel.city} · {selectedHotel.star_rating}.0 Star Property
                  {translatedLang ? ` · Translated to ${translatedLang}` : ''}
                </div>
                <div className="flex items-center gap-2">
                  <label htmlFor="hotel-translate-lang" className="sr-only">
                    Translate property language
                  </label>
                  <select
                    id="hotel-translate-lang"
                    value={targetLang}
                    onChange={(e) => setTargetLang(e.target.value)}
                    className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700"
                  >
                    {SUPPORTED_TRANSLATION_LANGUAGES.filter((l) => l !== 'English').map((lang) => (
                      <option key={lang} value={lang}>
                        {lang}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={translatingProperty}
                    onClick={async () => {
                      setTranslatingProperty(true);
                      try {
                        const texts: Record<string, string> = {
                          hotelDesc: selectedHotel.description,
                          hotelAddr: selectedHotel.address,
                        };
                        for (const rt of roomTypes) {
                          texts[`rtDesc_${rt.id}`] = rt.description;
                          texts[`rtAmen_${rt.id}`] = rt.amenities;
                        }
                        const res = await apiRequest<{
                          targetLanguage: string;
                          translations: Record<string, string>;
                        }>('/api/ai/translate', {
                          method: 'POST',
                          body: { texts, targetLanguage: targetLang },
                        });
                        setTranslatedCopy(res.translations);
                        setTranslatedLang(res.targetLanguage);
                      } catch (err) {
                        notify(
                          'error',
                          err instanceof Error ? err.message : 'Unable to translate property details.'
                        );
                      } finally {
                        setTranslatingProperty(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 border border-blue-200 hover:bg-blue-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    <Languages className="w-3.5 h-3.5 shrink-0" />
                    <span>{translatingProperty ? 'Translating...' : 'Translate Listing'}</span>
                  </button>
                  {translatedLang && (
                    <button
                      type="button"
                      onClick={() => {
                        setTranslatedLang(null);
                        setTranslatedCopy({});
                      }}
                      className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                    >
                      Original
                    </button>
                  )}
                </div>
              </div>
              <h1 className="text-3xl font-bold text-slate-900 mt-2">{selectedHotel.name}</h1>
              <p className="text-sm text-slate-600 mt-1">
                {translatedLang && translatedCopy.hotelAddr ? translatedCopy.hotelAddr : selectedHotel.address}
              </p>
              <p className="text-sm text-slate-700 mt-4 leading-relaxed">
                {translatedLang && translatedCopy.hotelDesc ? translatedCopy.hotelDesc : selectedHotel.description}
              </p>
            </div>
            <div className="pt-6 mt-6 border-t border-slate-200 flex flex-wrap gap-6 text-xs text-slate-600">
              <span>Phone: {selectedHotel.phone}</span>
              <span>Email: {selectedHotel.email}</span>
            </div>
          </div>
        </div>

        {/* Date-range live availability re-check */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            openHotelDetail(selectedHotel.id, checkIn, checkOut, guests);
          }}
          className="bg-white border border-slate-200 rounded-2xl p-5 grid grid-cols-1 sm:grid-cols-4 gap-4 items-end"
        >
          <div>
            <label htmlFor="detail-in" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Check-In
            </label>
            <input
              id="detail-in"
              type="date"
              min={today}
              value={checkIn}
              onChange={(e) => handleDateChange(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
            />
          </div>
          <div>
            <label htmlFor="detail-out" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Check-Out
            </label>
            <input
              id="detail-out"
              type="date"
              min={addDaysIso(checkIn, 1)}
              value={checkOut}
              onChange={(e) => setCheckOut(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
            />
          </div>
          <div>
            <label htmlFor="detail-guests" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Guests
            </label>
            <input
              id="detail-guests"
              type="number"
              min={1}
              max={12}
              value={guests}
              onChange={(e) => setGuests(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2.5 text-sm font-semibold text-white bg-[#0F9D92] hover:bg-[#0D7E75] rounded-lg transition-colors cursor-pointer"
          >
            Check Availability
          </button>
        </form>

        <div>
          <h2 className="text-xl font-bold text-slate-900 mb-4">
            Room Categories ({nights} Night{nights !== 1 ? 's' : ''})
          </h2>
          {roomTypes.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-slate-600">
              No room categories accommodate {guests} guest(s). Try adjusting the guest count.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {roomTypes.map((rt) => {
                const avail = rt.available_rooms ?? 0;
                return (
                  <div key={rt.id} className="bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col">
                    <SafeImage src={rt.image_url} alt={rt.name} className="w-full h-52 object-cover" />
                    <div className="p-6 flex-1 flex flex-col justify-between">
                      <div>
                        <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                          <span>Up to {rt.capacity} Guests · {rt.bed_type}</span>
                          <span className={`font-semibold ${avail > 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                            {avail > 0 ? `${avail} ${avail === 1 ? 'Room' : 'Rooms'} Available` : 'Sold Out'}
                          </span>
                        </div>
                        <h3 className="text-lg font-bold text-slate-900 mt-1.5">{rt.name}</h3>
                        <p className="text-sm text-slate-600 mt-2">
                          {translatedLang && translatedCopy[`rtDesc_${rt.id}`]
                            ? translatedCopy[`rtDesc_${rt.id}`]
                            : rt.description}
                        </p>
                        <p className="text-xs text-teal-700 mt-3">
                          {translatedLang && translatedCopy[`rtAmen_${rt.id}`]
                            ? translatedCopy[`rtAmen_${rt.id}`]
                            : rt.amenities}
                        </p>
                      </div>
                      <div className="pt-4 mt-5 border-t border-slate-200 flex items-center justify-between">
                        <div>
                          <div className="text-lg font-bold text-slate-900 font-mono-num">
                            {formatCurrencyINR(rt.base_price)}
                            <span className="text-xs font-normal text-slate-500"> /night</span>
                          </div>
                          <div className="text-xs text-slate-500 font-mono-num">
                            Est. {formatCurrencyINR(rt.base_price * nights)} total
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={avail <= 0}
                          onClick={() => {
                            setSelectedRoomType(rt);
                            setSection('book');
                          }}
                          className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 disabled:text-slate-500 rounded-lg transition-colors cursor-pointer"
                        >
                          {avail > 0 ? 'Book Room' : 'Unavailable'}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ===========================================================================
  // HOTELS SEARCH RESULTS VIEW
  // ===========================================================================
  if (section === 'hotels') {
    return (
      <div className="max-w-7xl mx-auto px-6 py-10 space-y-8">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            runHotelSearch();
          }}
          className="bg-white border border-slate-200 rounded-2xl p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 items-end"
        >
          <div>
            <label htmlFor="search-city" className="block text-xs font-semibold text-slate-700 mb-1.5">
              City or Hotel Name
            </label>
            <input
              id="search-city"
              type="text"
              list="stay-cities"
              value={cityFilter}
              onChange={(e) => setCityFilter(e.target.value)}
              placeholder="All destinations"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <datalist id="stay-cities">
              {cities.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </div>
          <div>
            <label htmlFor="search-in" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Check-In
            </label>
            <input
              id="search-in"
              type="date"
              min={today}
              value={checkIn}
              onChange={(e) => handleDateChange(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
            />
          </div>
          <div>
            <label htmlFor="search-out" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Check-Out
            </label>
            <input
              id="search-out"
              type="date"
              min={addDaysIso(checkIn, 1)}
              value={checkOut}
              onChange={(e) => setCheckOut(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
            />
          </div>
          <div>
            <label htmlFor="search-guests" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Guests
            </label>
            <input
              id="search-guests"
              type="number"
              min={1}
              max={12}
              value={guests}
              onChange={(e) => setGuests(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors cursor-pointer"
          >
            Filter Stays
          </button>
        </form>

        <div className="flex flex-wrap items-baseline justify-between gap-4">
          <h1 className="text-2xl font-bold text-slate-900">
            Available Properties ({searchResults.length})
          </h1>
          <span className="text-xs text-slate-500 font-mono-num">
            Live availability for {checkIn} to {checkOut} · {guests} Guest{guests !== 1 ? 's' : ''}
          </span>
        </div>

        {loadingList ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[1, 2, 3].map((k) => (
              <div key={k} className="bg-white border border-slate-200 rounded-2xl h-80 animate-pulse" />
            ))}
          </div>
        ) : searchResults.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center">
            <h2 className="text-lg font-bold text-slate-900">No rooms matched your filter</h2>
            <p className="text-sm text-slate-600 mt-1">Try clearing the destination filter or adjusting travel dates.</p>
            <button
              type="button"
              onClick={() => {
                setCityFilter('');
                runHotelSearch('', today, addDaysIso(today, 2), 1);
              }}
              className="mt-4 px-4 py-2 text-sm font-semibold text-blue-700 border border-blue-200 rounded-lg hover:bg-blue-50 cursor-pointer"
            >
              Reset Search
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {searchResults.map((h) => (
              <article key={h.id} className="bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col hover:shadow-md transition-shadow">
                <SafeImage src={h.image_url} alt={h.name} className="w-full h-52 object-cover" />
                <div className="p-6 flex-1 flex flex-col justify-between">
                  <div>
                    <div className="text-xs font-medium text-slate-500">
                      {h.city} · {h.star_rating}.0 Stars ·{' '}
                      <span className="text-emerald-700 font-semibold">
                        {h.available_rooms} {h.available_rooms === 1 ? 'Room' : 'Rooms'} Free
                      </span>
                    </div>
                    <h2 className="text-lg font-bold text-slate-900 mt-1.5">{h.name}</h2>
                    <p className="text-xs text-slate-600 mt-1">{h.address}</p>
                  </div>
                  <div className="pt-4 mt-5 border-t border-slate-200 flex items-center justify-between">
                    <div>
                      <div className="text-xs text-slate-500">From</div>
                      <div className="text-lg font-bold text-slate-900 font-mono-num">
                        {formatCurrencyINR(h.starting_price)}
                        <span className="text-xs font-normal text-slate-500"> /night</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => openHotelDetail(h.id)}
                      className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors cursor-pointer"
                    >
                      Select Room
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    );
  }

  // ===========================================================================
  // PUBLIC LANDING VIEW (DEFAULT)
  // ===========================================================================
  return (
    <div>
      {/* Hero Banner */}
      <section className="relative min-h-[520px] flex items-center bg-[#14213D] text-white overflow-hidden">
        <img
          src="/src/assets/images/hero_resort_oceanfront_1796315111757.jpg"
          alt="Grand Azure Resort beachfront pavilion at golden hour"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(105deg, rgba(20, 33, 61, 0.92) 0%, rgba(20, 33, 61, 0.72) 55%, rgba(15, 157, 146, 0.25) 100%)',
          }}
        />
        <div className="relative max-w-7xl mx-auto px-6 py-20 w-full">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold text-amber-300 tracking-wide mb-3">
              Unified Hospitality Operations & Live Room Inventory
            </p>
            <h1
              className="font-extrabold tracking-tight text-white leading-[1.08]"
              style={{ fontSize: 'clamp(2.25rem, 4vw, 3.6rem)', textWrap: 'balance' }}
            >
              Book verified stays backed by real-time hotel operations.
            </h1>
            <p className="text-base text-slate-200 mt-5 leading-relaxed max-w-xl">
              Discover active properties with live unbooked room counts, reserve effortlessly, and keep reception and housekeeping synchronized on one database.
            </p>
            <div className="mt-8 flex flex-wrap gap-4">
              <button
                type="button"
                onClick={() => runHotelSearch()}
                className="px-6 py-3 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors cursor-pointer"
              >
                Explore Active Hotels
              </button>
              <button
                type="button"
                onClick={() => setSection('partner')}
                className="px-6 py-3 text-sm font-semibold text-white border border-white/30 hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
              >
                List Your Property
              </button>
              {!currentUser && (
                <button
                  type="button"
                  onClick={() => setSection('auth')}
                  className="px-6 py-3 text-sm font-semibold text-white border border-white/30 hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
                >
                  Open Role Portal
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Search Dock */}
      <section className="max-w-6xl mx-auto px-6 -mt-10 relative z-10">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            runHotelSearch();
          }}
          className="bg-white border border-slate-200 rounded-2xl p-5 shadow-lg grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-4 items-end"
        >
          <div className="lg:col-span-4">
            <label htmlFor="hero-city" className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1.5">
              <Search className="w-3.5 h-3.5 text-slate-400" /> Destination City
            </label>
            <input
              id="hero-city"
              type="text"
              list="hero-cities"
              value={cityFilter}
              onChange={(e) => setCityFilter(e.target.value)}
              placeholder="Goa, Mumbai, Udaipur..."
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
            />
            <datalist id="hero-cities">
              {cities.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </div>
          <div className="lg:col-span-3">
            <label htmlFor="hero-in" className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1.5">
              <Calendar className="w-3.5 h-3.5 text-slate-400" /> Check-In
            </label>
            <input
              id="hero-in"
              type="date"
              min={today}
              value={checkIn}
              onChange={(e) => handleDateChange(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg font-mono-num"
            />
          </div>
          <div className="lg:col-span-3">
            <label htmlFor="hero-out" className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1.5">
              <Calendar className="w-3.5 h-3.5 text-slate-400" /> Check-Out
            </label>
            <input
              id="hero-out"
              type="date"
              min={addDaysIso(checkIn, 1)}
              value={checkOut}
              onChange={(e) => setCheckOut(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg font-mono-num"
            />
          </div>
          <div className="lg:col-span-2">
            <button
              type="submit"
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
            >
              <Users className="w-4 h-4 hidden xl:inline" /> Search Stays
            </button>
          </div>
        </form>
      </section>

      {/* Featured Hotels */}
      <section className="max-w-7xl mx-auto px-6 py-16">
        <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
          <div>
            <p className="text-xs font-semibold text-blue-700">Curated Active Properties</p>
            <h2 className="text-2xl font-bold text-slate-900 mt-1">Featured Hotels & Resorts</h2>
          </div>
          <button
            type="button"
            onClick={() => runHotelSearch()}
            className="text-sm font-semibold text-blue-700 hover:underline underline-offset-4 cursor-pointer"
          >
            View All Active Properties
          </button>
        </div>

        {loadingList ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {[1, 2].map((k) => (
              <div key={k} className="bg-white border border-slate-200 rounded-2xl h-80 animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {featuredHotels.map((h) => (
              <article key={h.id} className="bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col hover:shadow-md transition-shadow">
                <SafeImage src={h.image_url} alt={h.name} className="w-full h-52 object-cover" />
                <div className="p-6 flex-1 flex flex-col justify-between">
                  <div>
                    <div className="text-xs font-medium text-slate-500">
                      {h.city} · {h.star_rating}.0 Stars · {h.available_rooms ?? 0}{' '}
                      {(h.available_rooms ?? 0) === 1 ? 'Room' : 'Rooms'} Ready
                    </div>
                    <h3 className="text-lg font-bold text-slate-900 mt-1.5">{h.name}</h3>
                    <p className="text-sm text-slate-600 mt-2 line-clamp-2">{h.description}</p>
                  </div>
                  <div className="pt-4 mt-5 border-t border-slate-200 flex items-center justify-between">
                    <div>
                      <div className="text-xs text-slate-500">Starting from</div>
                      <div className="text-lg font-bold text-slate-900 font-mono-num">
                        {h.starting_price ? formatCurrencyINR(h.starting_price) : 'Check Rates'}
                        {h.starting_price && <span className="text-xs font-normal text-slate-500"> /night</span>}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => openHotelDetail(h.id)}
                      className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors cursor-pointer"
                    >
                      View Rooms
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Four Integrated Modules Section */}
      <section id="capabilities" className="bg-white border-t border-b border-slate-200 py-16">
        <div className="max-w-7xl mx-auto px-6">
          <div className="max-w-2xl mb-10">
            <h2 className="text-2xl font-bold text-slate-900">Four Role Workspaces, One Live Database</h2>
            <p className="text-sm text-slate-600 mt-2">
              Every action—from Admin property approval to Guest check-out and Housekeeping turnover—updates live room inventory immediately.
            </p>
          </div>

          <div id="workflow" className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            <div className="border border-slate-200 rounded-2xl p-6 bg-[#F8FAFC]">
              <h3 className="text-base font-bold text-slate-900">01. Admin Governance</h3>
              <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                Approve pending properties, provision Hotel Managers, control account access, and track revenue across every property.
              </p>
            </div>
            <div className="border border-slate-200 rounded-2xl p-6 bg-[#F8FAFC]">
              <h3 className="text-base font-bold text-slate-900">02. Hotel Manager Desk</h3>
              <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                Configure room categories and physical rooms, confirm arrivals, check guests in or out, and dispatch cleaning tasks.
              </p>
            </div>
            <div className="border border-slate-200 rounded-2xl p-6 bg-[#F8FAFC]">
              <h3 className="text-base font-bold text-slate-900">03. Guest Booking</h3>
              <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                Search live unbooked inventory by travel dates, reserve atomically without double-booking, and manage upcoming stays.
              </p>
            </div>
            <div className="border border-slate-200 rounded-2xl p-6 bg-[#F8FAFC]">
              <h3 className="text-base font-bold text-slate-900">04. Housekeeping Sync</h3>
              <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                Work prioritized room cleaning tasks from Pending to In Progress and Completed, restoring rooms to Available automatically.
              </p>
            </div>
          </div>
        </div>
      </section>

      <IsoComplianceLandingSection onOpenPage={() => setSection('compliance')} />
    </div>
  );
}
