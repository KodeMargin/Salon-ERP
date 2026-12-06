-- Cash handed over for a cash payment, when it was more than the payment (the rest went back as change). amount stays
-- what was kept, so takings and the cash drawer are unchanged; the receipt shows "Cash received" and "Change" from this.
alter table payments add column tendered numeric(10,2)
  check (tendered is null or (method = 'cash' and tendered > amount and amount > 0));
