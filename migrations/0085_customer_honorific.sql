-- Ngôn xưng theo khách sỉ trong mẫu tin Zalo ({xung_ho}): "anh", "chị", "cô", "quý khách"… NULL/trống = "quý khách".
ALTER TABLE customers ADD COLUMN honorific TEXT;
