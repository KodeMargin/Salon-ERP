-- 1.49: the paper the salon's receipt printer takes. 80 mm till roll (most receipt printers), 58 mm till roll (small and
-- mobile printers), or an A4/Letter sheet on an office printer. The receipt print route lays the receipt out for it.
alter table tenants add column receipt_paper text not null default '80mm' check (receipt_paper in ('80mm', '58mm', 'a4'));
