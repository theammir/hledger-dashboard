-- Before price sources existed, the server fetched from a stand-in with fixed
-- rates (USD/UAH 41.50 and the like), and those rows were stored without a
-- source. They are not real prices: left pending, they would be valued and
-- then committed to the journal. Every fetch since 0002 records its source.
DELETE FROM pending_price WHERE source IS NULL;
