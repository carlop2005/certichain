-- Garanti iniziali del Consorzio: n = 3, firme richieste m = 2 (ARCHITETTURA.md §2.2).
-- I wallet sono gli account Hardhat 2, 3 e 4, in minuscolo come richiede §3.1.
-- Enti ed email sono DATI DI PROVA.
-- ATTENZIONE: le chiavi private di questi account sono pubbliche.
-- Su Sepolia o Arbitrum One sostituire i wallet PRIMA del primo avvio.

WITH dati (wallet, ente, email) AS (
  VALUES
    ('0x3c44cdddb6a900fa2b585dd299e03d12fa4293bc', 'Università di Prova 1', 'garante1@example.org'),
    ('0x90f79bf6eb2c4f870365e785982e1f101e93b906', 'Università di Prova 2', 'garante2@example.org'),
    ('0x15d34aaf54267db7d7c367839aaf71a00a2c6a65', 'Università di Prova 3', 'garante3@example.org')
), utenti AS (
  INSERT INTO utente (wallet_address, ruolo)
  SELECT wallet, 'GARANTE' FROM dati
  RETURNING id, wallet_address
)
INSERT INTO membro_garante (id, ente_appartenenza, email_istituzionale)
SELECT utenti.id, dati.ente, dati.email
FROM utenti JOIN dati ON dati.wallet = utenti.wallet_address;
