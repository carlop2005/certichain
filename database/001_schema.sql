CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ===== ENUM DEL DIAGRAMMA DELLE CLASSI =====
CREATE TYPE stato_ente             AS ENUM ('PENDING','ISSUER','REVOKED');
CREATE TYPE stato_certificato      AS ENUM ('PRELIMINARE','VALID','REVOKED','BURNED_GDPR');
CREATE TYPE stato_proposta         AS ENUM ('PENDING','APPROVED','EXECUTED','REJECTED');
CREATE TYPE stato_pratica          AS ENUM ('PENDING','IN_CORSO','COMPLETATA','REJECTED');
-- Gli ultimi due valori sono un'estensione: vedi decisione D-07
CREATE TYPE tipo_azione_governance AS ENUM ('ACCREDITAMENTO','REVOCA_ENTE','RIEMISSIONE_SBT','CANCELLAZIONE_GDPR');
-- Enum tecnico: discriminatore della gerarchia Utente e claim "ruolo" del JWT
CREATE TYPE ruolo_utente           AS ENUM ('GARANTE','ISSUER','TITOLARE');

-- ===== GERARCHIA UTENTE (una tabella per classe, PK condivisa) =====
CREATE TABLE utente (
  id             UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_address VARCHAR(42)  NOT NULL UNIQUE CHECK (wallet_address ~ '^0x[0-9a-f]{40}$'),
  ruolo          ruolo_utente NOT NULL,
  nonce_auth     VARCHAR(32),
  nonce_scadenza TIMESTAMPTZ,
  attivo         BOOLEAN      NOT NULL DEFAULT TRUE,
  creato_il      TIMESTAMPTZ  NOT NULL DEFAULT now(),
  CHECK ((nonce_auth IS NULL) = (nonce_scadenza IS NULL))
);

CREATE TABLE membro_garante (
  id                  UUID         PRIMARY KEY REFERENCES utente(id) ON DELETE CASCADE,
  ente_appartenenza   VARCHAR(200) NOT NULL,
  email_istituzionale VARCHAR(254) NOT NULL
);

CREATE TABLE ente_emittente (
  id                         UUID         PRIMARY KEY REFERENCES utente(id) ON DELETE CASCADE,
  denominazione_ufficiale    VARCHAR(200) NOT NULL,
  codice_ateneo              VARCHAR(20)  NOT NULL,
  contatto_istituzionale     VARCHAR(254) NOT NULL,
  stato_accreditamento       stato_ente   NOT NULL DEFAULT 'PENDING',
  data_compromissione_chiavi TIMESTAMPTZ
);
-- Un solo wallet attivo per ateneo; dopo una revoca lo stesso ateneo rientra con un wallet nuovo
CREATE UNIQUE INDEX uq_ente_codice_attivo ON ente_emittente (codice_ateneo)
  WHERE stato_accreditamento = 'ISSUER';

CREATE TABLE titolare (
  id                  UUID    PRIMARY KEY REFERENCES utente(id) ON DELETE CASCADE,
  nome                BYTEA   NOT NULL,                 -- cifrato pgcrypto
  cognome             BYTEA   NOT NULL,                 -- cifrato pgcrypto
  codice_fiscale      BYTEA   NOT NULL,                 -- cifrato pgcrypto
  codice_fiscale_hmac BYTEA   NOT NULL UNIQUE,          -- indice cieco per ricerca/unicità
  spid_verificato     BOOLEAN NOT NULL DEFAULT TRUE
);

-- ===== CERTIFICATO =====
CREATE TABLE certificato (
  certificate_id          VARCHAR(66)       PRIMARY KEY CHECK (certificate_id ~ '^0x[0-9a-f]{64}$'),
  token_id_sbt            NUMERIC(78,0)     UNIQUE,
  titolo_studio           BYTEA,                        -- cifrato; NULL dopo UC-06
  data_conseguimento      DATE,                         -- NULL dopo UC-06
  data_emissione          TIMESTAMPTZ       NOT NULL DEFAULT now(), -- sovrascritta col timestamp del blocco
  salt                    BYTEA,                        -- cifrato; NULL dopo UC-06
  salted_hash             VARCHAR(66)       CHECK (salted_hash ~ '^0x[0-9a-f]{64}$'),
  cid_ipfs                BYTEA,                        -- cifrato; NULL dopo UC-06
  key_id_kms              VARCHAR(64),                  -- NULL dopo UC-06
  stato                   stato_certificato NOT NULL DEFAULT 'PRELIMINARE',
  motivo_revoca           BYTEA,                        -- cifrato; valorizzato solo da UC-04
  ente_id                 UUID              NOT NULL REFERENCES ente_emittente(id),
  titolare_id             UUID              REFERENCES titolare(id), -- NULL dopo UC-06
  wallet_titolare         VARCHAR(42)       CHECK (wallet_titolare ~ '^0x[0-9a-f]{40}$'), -- NULL dopo UC-06
  previous_certificate_id VARCHAR(66)       UNIQUE REFERENCES certificato(certificate_id), -- "sostituisce" 0..1
  deadline_mint           BIGINT,                       -- secondi Unix
  tx_hash_emissione       VARCHAR(66),
  tx_hash_revoca          VARCHAR(66),
  creato_il               TIMESTAMPTZ       NOT NULL DEFAULT now(),
  CHECK (previous_certificate_id <> certificate_id),
  -- Un certificato attivo ha tutti i dati off-chain...
  CONSTRAINT ck_dati_presenti CHECK (stato NOT IN ('VALID','REVOKED') OR (
    token_id_sbt IS NOT NULL AND titolo_studio IS NOT NULL AND data_conseguimento IS NOT NULL
    AND salt IS NOT NULL AND salted_hash IS NOT NULL AND cid_ipfs IS NOT NULL
    AND key_id_kms IS NOT NULL AND titolare_id IS NOT NULL AND wallet_titolare IS NOT NULL)),
  -- ...uno cancellato ex Art. 17 non ne ha nessuno (Crypto-Shredding)
  CONSTRAINT ck_crypto_shredding CHECK (stato <> 'BURNED_GDPR' OR (
    titolo_studio IS NULL AND data_conseguimento IS NULL AND salt IS NULL AND cid_ipfs IS NULL
    AND key_id_kms IS NULL AND motivo_revoca IS NULL AND titolare_id IS NULL
    AND wallet_titolare IS NULL AND tx_hash_emissione IS NULL AND tx_hash_revoca IS NULL))
);
CREATE INDEX ix_certificato_ente        ON certificato (ente_id, stato);
CREATE INDEX ix_certificato_titolare    ON certificato (titolare_id);
CREATE INDEX ix_certificato_preliminare ON certificato (creato_il) WHERE stato = 'PRELIMINARE';

-- Pratica preliminare di UC-04: l'esistenza della riga equivale allo stato PENDING_REVOCATION
CREATE TABLE pratica_revoca (
  pratica_id     UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  certificate_id VARCHAR(66) NOT NULL UNIQUE REFERENCES certificato(certificate_id) ON DELETE CASCADE,
  motivazione    BYTEA       NOT NULL,                  -- cifrato pgcrypto
  tx_hash        VARCHAR(66),
  creato_il      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ===== RECOVERY (UC-05) E GDPR (UC-06) =====
CREATE TABLE richiesta_recovery (
  richiesta_id         UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  titolare_id          UUID          REFERENCES titolare(id) ON DELETE CASCADE, -- NULL se il profilo non esiste (REJECTED)
  codice_fiscale_hmac  BYTEA,                           -- solo per i tentativi rifiutati senza profilo
  vecchio_wallet       VARCHAR(42),
  nuovo_wallet         VARCHAR(42)   NOT NULL,
  firma_nuovo_wallet   VARCHAR(132)  NOT NULL,
  stato                stato_pratica NOT NULL DEFAULT 'PENDING',
  data_richiesta       TIMESTAMPTZ   NOT NULL DEFAULT now(),
  data_chiusura        TIMESTAMPTZ,
  CHECK (stato = 'REJECTED' OR (titolare_id IS NOT NULL AND vecchio_wallet IS NOT NULL))
);
CREATE UNIQUE INDEX uq_recovery_attiva ON richiesta_recovery (titolare_id)  WHERE stato IN ('PENDING','IN_CORSO');
CREATE UNIQUE INDEX uq_recovery_wallet ON richiesta_recovery (nuovo_wallet) WHERE stato IN ('PENDING','IN_CORSO');

CREATE TABLE richiesta_recovery_certificato (           -- associazione "riguarda" 1..*
  richiesta_id   UUID        NOT NULL REFERENCES richiesta_recovery(richiesta_id) ON DELETE CASCADE,
  certificate_id VARCHAR(66) NOT NULL REFERENCES certificato(certificate_id) ON DELETE CASCADE,
  approvato_il   TIMESTAMPTZ,                           -- approvazione dell'ateneo
  riemesso       BOOLEAN     NOT NULL DEFAULT FALSE,    -- FALSE = "da riemettere"
  tx_hash        VARCHAR(66),
  PRIMARY KEY (richiesta_id, certificate_id)
);

CREATE TABLE richiesta_gdpr (                           -- una riga per ateneo: vedi decisione D-09
  richiesta_id          UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  titolare_id           UUID          REFERENCES titolare(id) ON DELETE SET NULL, -- la prova di evasione resta, anonima
  ente_id               UUID          NOT NULL REFERENCES ente_emittente(id),
  ambito_cancellazione  VARCHAR(500)  NOT NULL,         -- 'TUTTI' oppure elenco di codiceAteneo separati da virgola
  motivazione_rifiuto   BYTEA,                          -- cifrato pgcrypto
  stato                 stato_pratica NOT NULL DEFAULT 'PENDING',
  approvata_il          TIMESTAMPTZ,
  tx_hash               VARCHAR(66),
  data_richiesta        TIMESTAMPTZ   NOT NULL DEFAULT now(),
  data_evasione         TIMESTAMPTZ,
  CHECK (stato <> 'REJECTED' OR motivazione_rifiuto IS NOT NULL),
  CHECK ((stato IN ('COMPLETATA','REJECTED')) = (data_evasione IS NOT NULL))
);
CREATE UNIQUE INDEX uq_gdpr_attiva ON richiesta_gdpr (titolare_id, ente_id) WHERE stato IN ('PENDING','IN_CORSO');

CREATE TABLE richiesta_gdpr_certificato (               -- associazione "riguarda" 1..*
  richiesta_id   UUID        NOT NULL REFERENCES richiesta_gdpr(richiesta_id) ON DELETE CASCADE,
  certificate_id VARCHAR(66) NOT NULL REFERENCES certificato(certificate_id) ON DELETE CASCADE,
  PRIMARY KEY (richiesta_id, certificate_id)
);

-- ===== GOVERNANCE (UC-01, UC-02 e rami "ateneo REVOKED" di UC-05/UC-06) =====
CREATE TABLE proposta_governance (
  proposta_id           VARCHAR(66)            PRIMARY KEY CHECK (proposta_id ~ '^0x[0-9a-f]{64}$'),
  tipo_azione           tipo_azione_governance NOT NULL,
  ente_id               UUID                   NOT NULL REFERENCES ente_emittente(id), -- "riferita a"
  garante_promotore_id  UUID                   REFERENCES membro_garante(id),          -- "promuove" 0..1
  richiesta_recovery_id UUID                   REFERENCES richiesta_recovery(richiesta_id) ON DELETE CASCADE,
  richiesta_gdpr_id     UUID                   REFERENCES richiesta_gdpr(richiesta_id) ON DELETE CASCADE,
  motivazione           TEXT,
  data_compromissione   TIMESTAMPTZ,
  soglia_quorum         INTEGER                NOT NULL CHECK (soglia_quorum > 0),
  stato                 stato_proposta         NOT NULL DEFAULT 'PENDING',
  data_creazione        TIMESTAMPTZ            NOT NULL DEFAULT now(),
  data_scadenza         TIMESTAMPTZ            NOT NULL,       -- fine votazione: creazione + 30 giorni
  scadenza_firma        BIGINT                 NOT NULL,       -- campo EIP-712 "scadenza": creazione + 45 giorni
  data_chiusura         TIMESTAMPTZ,                           -- passaggio a EXECUTED o REJECTED
  tentativi_invio       INTEGER                NOT NULL DEFAULT 0,
  prossimo_tentativo_il TIMESTAMPTZ,
  ultimo_errore         TEXT,
  tx_hash               VARCHAR(66),
  CHECK (data_compromissione IS NULL OR tipo_azione = 'REVOCA_ENTE'),
  CHECK ((tipo_azione = 'RIEMISSIONE_SBT')    = (richiesta_recovery_id IS NOT NULL)),
  CHECK ((tipo_azione = 'CANCELLAZIONE_GDPR') = (richiesta_gdpr_id IS NOT NULL))
);
CREATE UNIQUE INDEX uq_proposta_ente_attiva ON proposta_governance (ente_id, tipo_azione)
  WHERE stato IN ('PENDING','APPROVED') AND tipo_azione IN ('ACCREDITAMENTO','REVOCA_ENTE');
CREATE UNIQUE INDEX uq_proposta_gdpr_attiva ON proposta_governance (richiesta_gdpr_id)
  WHERE stato IN ('PENDING','APPROVED');

CREATE TABLE proposta_certificato (                     -- certificati oggetto di RIEMISSIONE_SBT (1) o CANCELLAZIONE_GDPR (1..50)
  proposta_id    VARCHAR(66) NOT NULL REFERENCES proposta_governance(proposta_id) ON DELETE CASCADE,
  certificate_id VARCHAR(66) NOT NULL REFERENCES certificato(certificate_id) ON DELETE CASCADE,
  posizione      INTEGER     NOT NULL,                  -- l'ordine fa parte dell'hash EIP-712
  PRIMARY KEY (proposta_id, certificate_id),
  UNIQUE (proposta_id, posizione)
);

CREATE TABLE firma_governance (                         -- composizione: eliminata con la proposta
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  proposta_id     VARCHAR(66)  NOT NULL REFERENCES proposta_governance(proposta_id) ON DELETE CASCADE,
  garante_id      UUID         NOT NULL REFERENCES membro_garante(id),
  firma_eip712    VARCHAR(132) NOT NULL CHECK (firma_eip712 ~ '^0x[0-9a-f]{130}$'),
  voto_favorevole BOOLEAN      NOT NULL,
  motivazione     TEXT,                                 -- obbligatoria solo per il voto contrario su CANCELLAZIONE_GDPR
  timestamp_firma TIMESTAMPTZ  NOT NULL DEFAULT now(),
  UNIQUE (proposta_id, garante_id)
);

-- ===== AUDIT LOG =====
CREATE TABLE audit_log (
  log_id           UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  certificate_id   VARCHAR(66)  NOT NULL REFERENCES certificato(certificate_id) ON DELETE CASCADE,
  operatore_wallet VARCHAR(42)  NOT NULL,
  operatore_id     VARCHAR(50),                         -- matricola dichiarata dall'operatore: vedi decisione D-10
  azione           VARCHAR(40)  NOT NULL,
  timestamp        TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX ix_audit_certificato ON audit_log (certificate_id, timestamp);

-- ===== TABELLE TECNICHE (non presenti nel diagramma delle classi) =====
CREATE TABLE sincronizzazione_blockchain (              -- cursore del lettore di eventi
  contratto     VARCHAR(42) PRIMARY KEY,
  chain_id      BIGINT      NOT NULL,
  ultimo_blocco BIGINT      NOT NULL
);
CREATE TABLE asserzione_spid_usata (                    -- monouso: impedisce il riuso di un'asserzione
  jti       VARCHAR(64) PRIMARY KEY,
  scade_il  TIMESTAMPTZ NOT NULL
);
CREATE TABLE rimozione_pendente (                       -- chiavi KMS e file IPFS ancora da distruggere
  id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  key_id_kms        VARCHAR(64),
  cid_ipfs          BYTEA,                              -- cifrato pgcrypto
  richiesta_gdpr_id UUID        REFERENCES richiesta_gdpr(richiesta_id),
  kms_fatto         BOOLEAN     NOT NULL DEFAULT FALSE,
  ipfs_fatto        BOOLEAN     NOT NULL DEFAULT FALSE,
  tentativi         INTEGER     NOT NULL DEFAULT 0,
  creato_il         TIMESTAMPTZ NOT NULL DEFAULT now()
);
