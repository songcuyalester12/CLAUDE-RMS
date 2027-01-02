import { useMutation, useQueryClient } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

type Functions = Database["public"]["Functions"];
type NullableArgs<Name extends keyof Functions> = {
  [Key in keyof Functions[Name]["Args"]]: Functions[Name]["Args"][Key] | null;
};

const messages: Record<string, string> = {
  pin_wrong: "Wrong PIN. Try again.",
  pin_locked: "Too many wrong PINs. Wait 5 minutes, or ask the manager to set a new PIN.",
  pin_missing: "You have no PIN yet. Ask the manager to set one.",
  pin_format: "A PIN is exactly 4 numbers.",
  clock_state: "That step was already done. Close this and tap your name again.",
  photo_required: "A photo is needed to time in. Check that the camera is allowed.",
  own_record: "Only the owner can change your own hours.",
  time_invalid: "Choose a time that is not in the future.",
  week_paid: "This week is already marked paid. The owner can undo it on the Weekly Salary page.",
  week_not_over: "You can mark a week paid only on its Sunday or later.",
  week_start: "A pay week starts on a Monday.",
  net_negative: "The deductions are more than the pay.",
  amount_invalid: "Check the amounts. They cannot be negative or too large.",
  insufficient_stock: "There is not enough stock in this location. Stock cannot go below zero.",
  cost_required: "Set its unit cost first, on the Ingredients page.",
  opening_exists: "Opening stock is already recorded here. Use Adjust stock instead.",
  already_posted: "This was already recorded, so nothing was added twice.",
  already_reviewed: "Someone already decided on this.",
  already_submitted: "This count was already submitted.",
  own_request: "You cannot approve your own request. Ask the owner or another manager.",
  unit_not_allowed: "This unit has no conversion for the ingredient.",
  quantity_required: "Enter a quantity other than zero.",
  reason_required: "Write a reason first.",
  explanation_required: "Explain every difference first.",
  nothing_counted: "Enter at least one quantity first.",
  conversion_changed:
    "The unit conversion changed after this was requested. Reject it and ask for a new one.",
  ingredient_inactive: "This ingredient is deactivated. Reactivate it first.",
  ingredient_in_use:
    "It still has stock, a waiting request or an open count. Bring its stock to zero first.",
  location_unavailable: "This storage location is no longer available.",
  location_in_use: "It still has stock, a waiting request or an open count.",
  base_unit_locked: "The stock unit cannot change once stock has been recorded.",
  count_open: "A count is already open for this storage location.",
  count_date: "The count date must be today or yesterday.",
  cannot_reverse: "This entry cannot be reversed.",
  reverse_delivery: "This stock came from a delivery. Reverse the delivery in Stock Receiving.",
  over_limit: "This amount is above your approval limit. The owner has to approve it.",
  price_required: "Enter its price.",
  items_required: "Add at least one item.",
  item_repeated: "This item is listed twice.",
  date_passed: "Choose today or a later date.",
  supplier_unavailable: "This supplier is deactivated or belongs to another restaurant.",
  supplier_in_use: "This supplier still has an open order. Finish or cancel it first.",
  has_order: "This request already has a purchase order.",
  request_not_approved: "This request is not approved.",
  not_requested: "Only items on the approved request can be ordered.",
  not_ordered: "Only items on the order can be received.",
  has_deliveries: "A delivery is already recorded for this order.",
  order_not_open: "This order is not open. Refresh the page to see what changed.",
  discount_too_high: "The discount must be lower than the price of the items.",
  document_required: "Enter the invoice or delivery receipt number.",
  document_date: "The document date cannot be in the future or older than a year.",
  document_missing: "The photo did not finish uploading. Add it again.",
  duplicate_document: "This invoice or delivery receipt was already recorded for this supplier.",
  rejected_too_high: "The rejected quantity is more than what was delivered.",
  condition_required: "Choose what is wrong with the rejected items.",
  expired: "It is already expired. Reject it instead of accepting it.",
  has_payments: "A payment is recorded for this delivery. Cancel or reverse the payment first.",
  method_unavailable: "This payment method is no longer available.",
  amount_required: "Enter an amount above zero, with at most two decimals.",
  bill_unavailable: "This bill is no longer open.",
  over_balance: "The amount is more than what is still owed on this bill.",
  payment_not_approved: "This payment is not waiting to be paid.",
  paid_date: "The payment date cannot be in the future or older than a year.",
  reference_required: "Enter the payment reference number.",
  reverse_batch: "This stock belongs to a batch. Reverse the batch in Recipe Management.",
  category_required: "Choose a category.",
  category_in_use: "Menu items still use this category. Move or deactivate them first.",
  service_required: "Choose dine-in, takeout or both.",
  size_required: "Keep at least one size.",
  loyalty_off: "The loyalty card is not turned on.",
  consent_required: "Tick the box to agree before you continue.",
  mobile_invalid: "Enter a mobile number like 0917 123 4567.",
  mobile_taken: "This number already has a card. Tap “I already have a card” and enter your PIN.",
  pin_invalid: "The PIN must be 4 numbers.",
  pin_weak: "This PIN is too easy to guess. Choose another.",
  join_busy: "Many people are joining right now. Try again in a while.",
  card_gone: "This card is no longer active. Please ask at the counter.",
  already_stamped: "This order already has another card.",
  too_late: "A stamp can only be added on the day the order was paid.",
  not_enough_stamps: "This card does not have enough stamps yet.",
  totals_changed: "A sale changed the totals. Check the new amounts, then save again.",
  invalid_date: "Choose today or an earlier day.",
  send_first: "Send that order to the kitchen first, then accept the free item.",
  reward_not_on_order: "That item cannot be made free. Open the loyalty card again.",
  station_invalid: "Choose Kitchen or Cashier.",
  facebook_invalid: "Enter your Facebook page link, like facebook.com/yourstore.",
  promo_text: "Write a title and a message.",
  promo_photo: "This picture is too big. Choose another.",
  already_sent: "The alert for this promo was already sent.",
  push_not_ready: "Turn on the loyalty card and open this page again first.",
  push_unsupported: "This browser cannot receive alerts. Use Chrome, or Safari on iPhone.",
  reward_required: "Tick at least one free item first.",
  too_many_rewards: "Choose 20 free items at most.",
  expense_date: "Choose today or an earlier date.",
  receipt_missing: "The receipt photo did not upload. Choose it again.",
  choose_flavor: "Choose the flavor for the bundle first.",
  choose_option: "Tap the dish's choice first, one for each question.",
  options_invalid:
    "Check the choices. Each needs a name, no repeats, and an amount when it uses stock.",
  choice_options: "Each choice needs a name, how many picks, and at least one flavor.",
  size_in_combo: "A bundle still includes a size you removed. Change the bundle first.",
  combo_item: "A bundle can hold dishes and add-ons, but not another bundle.",
  price_waiting: "A price change for this item is already waiting for approval.",
  price_unchanged: "These are already the current prices.",
  has_recipe: "It already has a recipe. Revise that one instead.",
  has_batch_recipe: "This item has a batch recipe, so it stays a prepared item.",
  not_prepared: "Choose an ingredient in the Prepared items category.",
  recipe_open: "Another version of this recipe is still a draft or waiting for approval.",
  recipe_loop:
    "This recipe would need itself to be made. Remove the prepared item that uses this one.",
  recipe_not_approved: "This recipe has no approved version yet.",
  name_required: "Enter a name.",
  loss_invalid: "The preparation loss must be from 0 to below 100%.",
  servings_required: "Enter how many servings it makes and the size of one serving.",
  size_servings: "Enter how many servings each size uses.",
  output_required: "Enter how much finished product one batch makes.",
  no_recipe: "This item has no approved recipe yet.",
  ingredient_in_recipe: "A recipe still uses this ingredient. Revise the recipe first.",
  batches_required: "Enter how many batches were made.",
  used_required: "Enter how much was used. Enter 0 when it was not used.",
  not_in_recipe: "The recipe changed while this page was open. Open it again.",
  portion_required: "Enter the measured portion.",
  person_required: "Choose who served it.",
  ledger_is_permanent: "This record is final and cannot be changed.",
  duplicate_reference: "This reference number was already used for another payment.",
  regular_price_low: "The regular price must be higher than the promo price.",
  not_allowed_for_combo:
    "A bundle is already priced against its dishes, so it has no regular price.",
  not_sellable: "This is not on sale right now. Check its price and availability.",
  table_required: "Enter the table number.",
  order_closed: "This order is closed. Refresh the page to see what changed.",
  order_type_locked: "Dine-in or takeout cannot change once dishes are added.",
  order_too_big: "This order is too long. Start another one.",
  card_required: "Enter the name and ID number on the senior citizen or PWD card.",
  one_discount: "A dish can only have one discount.",
  cash_short: "The cash is less than the total.",
  parts_mismatch: "The payments do not add up to the total.",
  discount_range: "Enter a discount from 0 to 100 percent.",
  service_range: "Enter a service charge from 0 to 30 percent.",
  split_all: "Leave at least one dish on the first bill.",
  merge_type: "Only orders of the same kind can be merged.",
  sold_out: "A dish on this order is sold out.",
  table_reserved:
    "That table is reserved. Choose another, or press Guest arrived on the Tables screen.",
  table_booked: "That table already has a booking within two hours of this time.",
  booking_past: "Choose a date and time that is still to come.",
  guest_count: "Enter the number of guests.",
  table_busy: "Someone is still at that table. Press Customer left first.",
  table_unpaid: "That table has not paid yet.",
  table_in_use: "That table is in use or has a booking, so it cannot be removed.",
  table_name: "Type a table name, up to 20 letters.",
  table_name_taken: "Another table already has that name.",
  not_enough_stock:
    "Not enough stock left for this order. Check the numbers on the menu and take some off.",
  table_range: "Enter 0 to 100 tables.",
  delivery_details: "Enter the customer's name, phone number and address.",
  qr_off: "Ordering from your phone is not available. Please ask our staff.",
  too_many_waiting: "Your earlier order is still waiting. Please ask our staff.",
  already_paid: "This order was already paid.",
  invalid_layout: "That category list could not be saved.",
  note_too_long: "Keep the note to 200 letters or less.",
  shift_required: "Open a shift first, on the Shift tab, before taking or returning money.",
  shift_open: "A shift is already open. Close it first.",
  shift_closed: "This shift is already closed. Refresh the page.",
  shift_changed: "The drawer total changed while you were counting. Check it and try again.",
  cash_out_too_big: "That is more cash than the drawer should hold.",
  date_range: "Choose a start date before the end date, no more than a year apart.",
  total_changed: "The order changed. Check the new total with the customer, then confirm again.",
  reverse_sale: "This stock was used by a sale. Cancel the dish in Point of Sale instead.",
  cancel_waiting: "A cancellation is waiting for the manager. Decide on it first.",
  prepared_required: "Say whether the food was already prepared.",
};

/** For a refusal that a database function returns instead of raising. */
export function refusal(code: string): Error {
  return new Error(messages[code] ?? "The change could not be saved. Please try again.");
}

function toError(error: { code?: string; message: string; details?: string | null }): Error {
  const known = messages[error.message];
  if (known) return new Error(error.details ? `${error.details}: ${known}` : known);
  if (error.code === "42501") return new Error("You are not allowed to do this.");
  if (error.code === "23505") return new Error("This name already exists.");
  return new Error("The change could not be saved. Please try again.");
}

/** Runs one database function. The function itself checks the person, the branch and the rules. */
export async function call<Name extends keyof Functions & string>(
  name: Name,
  args: NullableArgs<Name>,
) {
  // The generated types leave out that these arguments may be null.
  const { data, error } = await supabase.rpc(name, args as Functions[Name]["Args"]);
  if (error) throw toError(error);
  return data;
}

/**
 * Runs one change, then refreshes every screen that shows stock, purchasing, recipe or audit records,
 * because one delivery or batch changes all of them.
 */
export function useRecordAction<Input, Output>(run: (input: Input) => Promise<Output>) {
  const queryClient = useQueryClient();
  return useMutation<Output, Error, Input>({
    mutationFn: run,
    onSettled: () =>
      Promise.all(
        [
          "purchasing",
          "inventory",
          "kitchen",
          "audit-logs",
          "pos",
          "attendance",
          "payroll",
          "expenses",
          "loyalty",
          "loyalty-promos",
          "loyalty-facebook",
          "restock",
        ].map((key) => queryClient.invalidateQueries({ queryKey: [key] })),
      ),
  });
}
