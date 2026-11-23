"use client";

import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Grid } from "@astryxdesign/core/Grid";


import ActionButton from "@/components/ui/ActionButton";
import { useEffect, useRef, useState } from "react";
import {
  dateKey, deleteScheduleDay, getScheduleDates, loadBookingSchedule, offsetDate, saveBookingSchedule, scheduleKey,
  validateSchedule, weekStart, type BookingSlot, type ScheduledSection,
} from "@/lib/booking-schedule";
import { venueAreaLabels, type Venue } from "@/types/venue";
import DrinkMenuEditor, { type DrinkMenuEditorHandle } from "@/components/vendor/DrinkMenuEditor";
import { useConfirmation } from "@/components/ui/use-confirmation";

const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const buttonClass = "rounded-md border border-neutral-300 px-4 py-2 text-sm font-semibold hover:border-primary disabled:opacity-50";
const selectedClass = " border-primary bg-primary text-on-primary";

function formatDate(date: string) {
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(new Date(`${date}T12:00:00`));
}

export default function WeeklyBookingEditor({ venue, disabled, menuRefreshVersion = 0, reservationRefreshVersion = 0 }: { venue: Venue; disabled: boolean; menuRefreshVersion?: number; reservationRefreshVersion?: number }) {
  const { confirm, confirmationDialog } = useConfirmation();
  const [week, setWeek] = useState(() => weekStart(dateKey(new Date())));
  const [days, setDays] = useState<number[]>(venue.bookingCalendar.availableWeekdays);
  const [knownDates, setKnownDates] = useState<string[]>([]);
  const [confirmedDates, setConfirmedDates] = useState<string[]>([]);
  const [sections, setSections] = useState<ScheduledSection[]>([]);
  const [dirty, setDirty] = useState<Set<string>>(new Set());
  const [menuDirty, setMenuDirty] = useState(false);
  const [menuSaving, setMenuSaving] = useState(false);
  const [menuReady, setMenuReady] = useState(false);
  const menuEditorRef = useRef<DrinkMenuEditorHandle>(null);
  const [confirmationVersion, setConfirmationVersion] = useState(0);
  const [activeDate, setActiveDate] = useState("");
  const [activeSection, setActiveSection] = useState("");
  const [activeSlot, setActiveSlot] = useState<BookingSlot>("night");
  const [slots, setSlots] = useState<BookingSlot[]>([]);
  const [busy, setBusy] = useState<"loading" | "saving" | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [weekLoading, setWeekLoading] = useState(true);
  const [weekError, setWeekError] = useState(false);
  const [weekRetry, setWeekRetry] = useState(0);
  const dirtyRef = useRef(dirty);
  const confirmedDatesRef = useRef(confirmedDates);
  const defaultDaysKey = venue.bookingCalendar.availableWeekdays.join(",");

  useEffect(() => { dirtyRef.current = dirty; }, [dirty]);
  useEffect(() => { confirmedDatesRef.current = confirmedDates; }, [confirmedDates]);

  useEffect(() => {
    if (disabled) return;
    let cancelled = false;
    // The venue or requested week changed; reset feedback before loading it.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setWeekLoading(true);
    setWeekError(false);
    async function loadWeek() {
      try {
        const dates = await getScheduleDates(venue.id, week);
        const loaded = dates.length ? await loadBookingSchedule(venue.id, venue.venueName, dates) : null;
        if (cancelled) return;
        setDays(dates.length ? dates.map((date) => new Date(`${date}T12:00:00`).getDay()) : defaultDaysKey.split(",").filter(Boolean).map(Number));
        setConfirmedDates(dates);
        setKnownDates(dates);
        setSections(loaded?.sections ?? []);
        setDirty(new Set());
        setActiveDate(dates[0] ?? "");
        if (loaded) {
          setSlots(loaded.slots);
          setActiveSlot((slot) => loaded.slots.includes(slot) ? slot : loaded.slots[0]);
          setMessage("Saved days are selected and their settings are loaded.");
        }
      } catch {
        if (!cancelled) setWeekError(true);
      } finally {
        if (!cancelled) setWeekLoading(false);
      }
    }
    void loadWeek();
    return () => { cancelled = true; };
  }, [week, venue.id, venue.venueName, defaultDaysKey, disabled, weekRetry, menuRefreshVersion]);

  useEffect(() => {
    const dates = confirmedDatesRef.current;
    if (!reservationRefreshVersion || !dates.length) return;
    let cancelled = false;
    async function refreshReservationHolds() {
      try {
        const latest = await loadBookingSchedule(venue.id, venue.venueName, dates);
        if (cancelled) return;
        setSections((current) => {
          const drafts = new Map(current.filter((section) => dirtyRef.current.has(scheduleKey(section))).map((section) => [scheduleKey(section), section]));
          return latest.sections.map((section) => {
            const draft = drafts.get(scheduleKey(section));
            return draft
              ? { ...section, ...draft, reservedStatus: section.reservedStatus, reservationStatus: section.reservationStatus }
              : section;
          });
        });
      } catch {
        if (!cancelled) setError("Reservation status could not be refreshed. Try reloading the schedule before changing availability.");
      }
    }
    void refreshReservationHolds();
    return () => { cancelled = true; };
  }, [reservationRefreshVersion, venue.id, venue.venueName]);

  function toggleDay(day: number) {
    if (busy || weekLoading || weekError || menuSaving) return;
    setDays((values) => values.includes(day) ? values.filter((value) => value !== day) : [...values, day]);
    setMessage("");
    setError("");
  }

  const selectedDates = [...days].sort((a, b) => a - b).map((day) => offsetDate(week, day));
  const removedDates = knownDates.filter((date) => !selectedDates.includes(date));
  const canConfirmChanges = selectedDates.every((date) => confirmedDates.includes(date));
  const selectionConfirmed = confirmedDates.length > 0 && selectedDates.join() === confirmedDates.join();
  const visibleSections = sections.filter((section) => section.date === activeDate && section.slot === activeSlot);
  const current = visibleSections.find((section) => section.id === activeSection) ?? visibleSections[0];

  async function changeWeek(value: string) {
    if (!value || value === week) return;
    const next = weekStart(value);
    if (next === week) return;
    if ((dirty.size || menuDirty || removedDates.length) && !await confirm({ title: "Discard unsaved changes?", message: "Discard unsaved section and drink changes and switch weeks?", confirmLabel: "Discard and switch" })) return;
    setMenuDirty(false);
    setWeekLoading(true);
    setKnownDates([]);
    setWeek(next);
    setSections([]);
    setConfirmedDates([]);
    setDirty(new Set());
    setMessage("");
    setError("");
  }

  async function confirmDays() {
    if (busy || !selectedDates.length) return;
    if ((sections.some((section) => dirty.has(scheduleKey(section)) && !selectedDates.includes(section.date))
      || (menuDirty && confirmedDates.some((date) => !selectedDates.includes(date))))
      && !await confirm({ title: "Discard unsaved changes?", message: "Discard unsaved changes for the days you removed?", confirmLabel: "Discard changes" })) return;
    setBusy("loading");
    setError("");
    setMessage("");
    try {
      const loaded = await loadBookingSchedule(venue.id, venue.venueName, selectedDates);
      const drafts = new Map(sections.filter((section) => dirty.has(scheduleKey(section))).map((section) => [scheduleKey(section), section]));
      const nextSections = loaded.sections.map((section) => drafts.get(scheduleKey(section)) ?? section);
      setSections(nextSections);
      setDirty(new Set(nextSections.filter((section) => drafts.has(scheduleKey(section))).map(scheduleKey)));
      setSlots(loaded.slots);
      setActiveSlot((slot) => loaded.slots.includes(slot) ? slot : loaded.slots[0]);
      setKnownDates((values) => [...new Set([...values, ...selectedDates])]);
      setConfirmedDates(selectedDates);
      setConfirmationVersion((value) => value + 1);
      setActiveDate((date) => selectedDates.includes(date) ? date : selectedDates[0]);
      setMessage(nextSections.length ? "Days confirmed. Saved settings are loaded; new dates use section defaults." : "No active sections are configured for this venue.");
    } catch {
      setError("Section settings could not be loaded. Your edits are still here. Try confirming days again.");
    } finally {
      setBusy(null);
    }
  }

  function updateSection(changes: Partial<ScheduledSection>) {
    if (!current) return;
    const key = scheduleKey(current);
    setSections((values) => values.map((section) => scheduleKey(section) === key ? { ...section, ...changes } : section));
    setDirty((values) => new Set(values).add(key));
    setMessage("");
    setError("");
  }

  async function confirmChanges() {
    if (busy || menuSaving || !canConfirmChanges || (!confirmedDates.length && !removedDates.length)) return;
    const retainedSections = sections.filter((section) => selectedDates.includes(section.date));
    const invalid = validateSchedule(retainedSections);
    if (invalid) {
      setActiveDate(invalid.date);
      setActiveSection(invalid.id);
      setActiveSlot(invalid.slot);
      setError(`Check the name, description, capacity, prices, and time for ${invalid.name || "this section"} on ${formatDate(invalid.date)}.`);
      return;
    }
    if (selectedDates.length && !menuEditorRef.current?.validate(selectedDates)) return;
    setBusy("saving");
    setError("");
    setMessage("");
    try {
      if (retainedSections.length) await saveBookingSchedule(retainedSections);
      if (selectedDates.length && !await menuEditorRef.current?.save(selectedDates)) {
        setError("Section settings were saved, but drink menus could not be saved. Your edits are still here; click Save changes to retry.");
        return;
      }
      for (const date of removedDates) await deleteScheduleDay(venue.id, date);
      setKnownDates(selectedDates);
      setConfirmedDates(selectedDates);
      setActiveDate((date) => selectedDates.includes(date) ? date : selectedDates[0] ?? "");
      if (!selectedDates.length) setMenuDirty(false);
      setSections((values) => values.filter((section) => selectedDates.includes(section.date)).map((section) => ({ ...section, name: section.name.trim(), description: section.description.trim(), saved: true })));
      setDirty(new Set());
      setMessage(removedDates.length ? `Changes saved. Settings deleted for ${removedDates.length} removed day${removedDates.length === 1 ? "" : "s"}.` : `Sections and drink menus saved for ${selectedDates.length} day${selectedDates.length === 1 ? "" : "s"}.`);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Changes could not be saved. Your edits are still here; please try again.");
    } finally {
      setBusy(null);
    }
  }

  return <section aria-labelledby="schedule-heading" className="sctn-panel p-4 sm:p-6">
    {confirmationDialog}
    <Heading level={2} id="schedule-heading" className="text-2xl font-semibold">Booking schedule</Heading>
    <Text as="p" type="supporting" color="secondary" className="mt-2 text-sm text-neutral-500">Saved days load automatically. Confirm newly selected days to edit them. Unselecting a day marks its section and drink settings for deletion when you click Save changes. Customer reservations are kept.</Text>
    {weekLoading && <Text as="p" type="inherit" color="inherit" role="status" className="mt-3 text-sm">Checking saved days…</Text>}
    {weekError && <Text as="p" type="inherit" color="inherit" role="alert" className="mt-3 text-sm text-red-700">Saved days could not be loaded. <button type="button" onClick={() => setWeekRetry((value) => value + 1)} className="underline">Retry loading week</button></Text>}
    <fieldset disabled={Boolean(busy) || menuSaving || disabled || weekLoading || weekError} className="mt-5 space-y-5 disabled:opacity-60">
      <HStack gap={3} vAlign="stretch" wrap="wrap" className="items-end">
        <button type="button" aria-label="Previous week" onClick={() => changeWeek(offsetDate(week, -7))} className={buttonClass}>Previous week</button>
        <label className="block text-sm text-neutral-500">Week starting Sunday
          <input type="date" value={week} onChange={(event) => changeWeek(event.target.value)} className="input mt-1" />
        </label>
        <button type="button" aria-label="Next week" onClick={() => changeWeek(offsetDate(week, 7))} className={buttonClass}>Next week</button>
      </HStack>
      <Text as="p" type="inherit" color="inherit" className="text-sm font-medium">{formatDate(week)} – {formatDate(offsetDate(week, 6))}</Text>
      <HStack gap={2} vAlign="stretch" wrap="wrap" className="" aria-label="Days to edit">
        {weekdays.map((day, index) => <button key={day} type="button" aria-pressed={days.includes(index)}
          onClick={() => void toggleDay(index)}
          className={buttonClass + (days.includes(index) ? selectedClass : "")}>
          {day}<Text as="span" type="inherit" color="inherit" className="mt-1 block text-xs">{formatDate(offsetDate(week, index))}</Text>
        </button>)}
      </HStack>
      <button type="button" disabled={!days.length} onClick={confirmDays} className="rounded-md bg-primary px-5 py-3 font-semibold text-on-primary disabled:opacity-50">
        {busy === "loading" ? "Loading days…" : "Confirm days"}
      </button>
      {!days.length && <Text as="p" type="supporting" color="secondary" className="text-sm text-neutral-500">Choose at least one day.</Text>}
    </fieldset>

    {message && <Text as="p" display="block" type="inherit" color="inherit" role="status" className="mt-5 rounded-md border border-primary px-4 py-3 text-sm">{message}</Text>}
    {error && <Text as="p" display="block" type="inherit" color="inherit" role="alert" className="mt-5 text-sm text-red-700">{error}</Text>}
    {confirmedDates.length > 0 && !selectionConfirmed && <Text as="p" display="block" type="supporting" color="secondary" className="mt-5 text-sm text-neutral-500">Confirm your updated days to continue editing. Your current edits are kept until you confirm.</Text>}

    {selectionConfirmed && sections.length > 0 && <fieldset disabled={Boolean(busy) || disabled} className="mt-7 space-y-5 disabled:opacity-60">
      <HStack gap={2} vAlign="stretch" wrap="wrap" role="tablist" aria-label="Confirmed booking days" className="">
        {confirmedDates.map((date) => <button key={date} type="button" role="tab" id={`day-${date}`} aria-selected={activeDate === date} aria-controls="booking-day-panel"
          onClick={() => setActiveDate(date)} className={buttonClass + (activeDate === date ? selectedClass : "")}>
          {weekdays[new Date(`${date}T12:00:00`).getDay()]} · {formatDate(date)}
          {sections.some((section) => section.date === date && dirty.has(scheduleKey(section))) ? " *" : ""}
        </button>)}
      </HStack>
      <VStack gap={5} id="booking-day-panel" role="tabpanel" aria-labelledby={`day-${activeDate}`} className="">
        {slots.length > 1 && <HStack gap={2} vAlign="stretch" className="" aria-label="Booking period">{slots.map((slot) => <button key={slot} type="button" aria-pressed={slot === activeSlot} onClick={() => setActiveSlot(slot)} className={buttonClass + (slot === activeSlot ? selectedClass : "")}>{slot === "day" ? "Daytime" : "Nighttime"}</button>)}</HStack>}
        <HStack gap={2} vAlign="stretch" role="tablist" aria-label="Sections for selected day" className="overflow-x-auto pb-2">
          {visibleSections.map((section) => <button key={section.id} type="button" role="tab" id={`section-tab-${section.id}`} aria-selected={current?.id === section.id} aria-controls="booking-section-panel"
            onClick={() => setActiveSection(section.id)} className={buttonClass + " shrink-0" + (current?.id === section.id ? selectedClass : "")}>
            <Text as="span" type="inherit" color="inherit" className="block text-xs">{venueAreaLabels[section.area]}</Text>{section.name}{dirty.has(scheduleKey(section)) ? " *" : ""}
          </button>)}
        </HStack>
        {current && <VStack id="booking-section-panel" role="tabpanel" aria-labelledby={`section-tab-${current.id}`} className="sctn-inset p-4">
          <fieldset disabled={Boolean(current.reservationStatus)}>
          <Heading level={3} className="text-lg font-semibold">{current.name} · {formatDate(current.date)}</Heading>
          <Text as="p" type="supporting" color="secondary" className="mt-1 text-xs text-neutral-500">{current.saved ? "Loaded from saved booking settings" : "Starting from section defaults"}{dirty.has(scheduleKey(current)) ? " · Unsaved changes" : ""}</Text>
          <Grid gap={4} className="mt-4 sm:grid-cols-2">
            <label className="text-sm text-neutral-500">Section name<input value={current.name} onChange={(event) => updateSection({ name: event.target.value })} className="input mt-1" /></label>
            {current.reservationStatus ? <VStack className="text-sm text-neutral-500">
              <Text as="span" type="inherit" color="inherit" className="block">Availability</Text>
              <Text as="p" type="inherit" color="inherit" className="input mt-1" aria-readonly="true">
                {current.reservationStatus === "pending" ? "Pending" : current.reservationStatus === "confirmed" ? "Approved · payment pending" : "Reserved"}
              </Text>
              <Text as="span" type="inherit" color="inherit" className="mt-2 block text-xs">
                {current.reservationStatus === "pending"
                  ? "Resolve this request in Pending reservations before changing availability."
                  : current.reservationStatus === "confirmed"
                    ? "This approved reservation holds the slot. If unpaid, it releases after cancellation or payment expiry."
                    : "This paid reservation holds the slot."}
              </Text>
            </VStack> : <label className="text-sm text-neutral-500">Availability<select value={current.status} onChange={(event) => updateSection({ status: event.target.value as ScheduledSection["status"] })} className="input mt-1"><option value="available">Available</option><option value="sold">Sold</option></select></label>}
            <label className="text-sm text-neutral-500">Capacity<input type="number" min="1" step="1" value={Number.isNaN(current.capacity) ? "" : current.capacity} onChange={(event) => updateSection({ capacity: event.target.value === "" ? NaN : Number(event.target.value) })} className="input mt-1" /></label>
            <label className="text-sm text-neutral-500">Reservation time<input type="time" value={current.time} onChange={(event) => updateSection({ time: event.target.value })} className="input mt-1" /></label>
            <label className="text-sm text-neutral-500">Minimum spend ($)<input type="number" min="0" step="0.01" value={Number.isNaN(current.minimumSpend) ? "" : current.minimumSpend} onChange={(event) => updateSection({ minimumSpend: event.target.value === "" ? NaN : Number(event.target.value) })} className="input mt-1" /></label>
            <label className="text-sm text-neutral-500">Deposit ($)<input type="number" min="0" step="0.01" value={Number.isNaN(current.deposit) ? "" : current.deposit} onChange={(event) => updateSection({ deposit: event.target.value === "" ? NaN : Number(event.target.value) })} className="input mt-1" /></label>
          </Grid>
          <label className="mt-4 block text-sm text-neutral-500">Description<textarea value={current.description} onChange={(event) => updateSection({ description: event.target.value })} className="input mt-1 min-h-24" /></label>
          </fieldset>
        </VStack>}
      </VStack>
    </fieldset>}
    {removedDates.length > 0 && <Text as="p" type="inherit" color="inherit" role="status" className="mt-5 text-sm">Pending deletion: {removedDates.map(formatDate).join(", ")}. Click Save changes to delete these days, or select them again to keep them.</Text>}
    {confirmedDates.length > 0 && <fieldset disabled={Boolean(busy) || disabled} hidden={!selectionConfirmed} className="mt-8">
      <DrinkMenuEditor ref={menuEditorRef} combinedSave onReadyChange={setMenuReady} venueId={venue.id} venueName={venue.venueName} dates={confirmedDates}
        refreshVersion={`${menuRefreshVersion}:${confirmationVersion}`}
        activeDate={activeDate} onSelectDate={setActiveDate} onDirtyChange={setMenuDirty} onSavingChange={setMenuSaving} />
    </fieldset>}
    {(selectionConfirmed || removedDates.length > 0) && <HStack gap={3} vAlign="stretch" wrap="wrap" className="mt-5 items-center justify-between border-t border-neutral-300 pt-5">
      <Text as="p" type="supporting" color="secondary" className="text-sm text-neutral-500">Saves sections and drink menus for all confirmed days and deletes days marked for removal. * Unsaved changes.</Text>
      <ActionButton type="button" disabled={Boolean(busy) || menuSaving || disabled || weekLoading || weekError || !canConfirmChanges || (selectedDates.length > 0 && !menuReady)} onClick={confirmChanges} variant="primary" label={busy === "saving" ? "Saving…" : "Save changes"} />
    </HStack>}
  </section>;
}
