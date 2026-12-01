-- N11: mã khách lẻ mới ngắn KL-0132 (dãy doc_sequences 'KL', day '-'). Mã cũ KL-yyyymmdd-nnnn giữ nguyên.
INSERT OR IGNORE INTO doc_sequences(prefix, day, seq)
  SELECT 'KL', '-', COUNT(*) FROM customers WHERE type = 'retail';
