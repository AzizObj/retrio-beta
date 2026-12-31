//! Tells whether something was signed with our key, with what Windows itself has for it: ECDSA on the curve P-256.

use sha2::{Digest, Sha256};
use std::{ptr, str};
use winapi::shared::bcrypt::{
    BCryptCloseAlgorithmProvider, BCryptDestroyKey, BCryptImportKeyPair,
    BCryptOpenAlgorithmProvider, BCryptVerifySignature, BCRYPT_ECCPUBLIC_BLOB,
    BCRYPT_ECDSA_P256_ALGORITHM, BCRYPT_ECDSA_PUBLIC_P256_MAGIC,
};

/// A public key and a signature are both two numbers of this many bytes.
const NUMBER: usize = 32;

/// `key` and `signature` are written as hex.
pub fn is_valid(key: &str, data: &[u8], signature: &str) -> bool {
    let (Some(key), Some(mut signature)) = (two_numbers(key), two_numbers(signature)) else {
        return false;
    };
    let mut hash = Sha256::digest(data);
    let mut key = [
        &BCRYPT_ECDSA_PUBLIC_P256_MAGIC.to_le_bytes()[..],
        &(NUMBER as u32).to_le_bytes(),
        &key,
    ]
    .concat();
    let wide = |text: &str| text.encode_utf16().chain(Some(0)).collect::<Vec<u16>>();
    let (name, kind) = (
        wide(BCRYPT_ECDSA_P256_ALGORITHM),
        wide(BCRYPT_ECCPUBLIC_BLOB),
    );
    // Every function answers zero when it worked.
    unsafe {
        let mut algorithm = ptr::null_mut();
        if BCryptOpenAlgorithmProvider(&mut algorithm, name.as_ptr(), ptr::null(), 0) != 0 {
            return false;
        }
        let mut imported = ptr::null_mut();
        let is_key = BCryptImportKeyPair(
            algorithm,
            ptr::null_mut(),
            kind.as_ptr(),
            &mut imported,
            key.as_mut_ptr(),
            key.len() as u32,
            0,
        ) == 0;
        let is_signed = is_key
            && BCryptVerifySignature(
                imported,
                ptr::null_mut(),
                hash.as_mut_ptr(),
                hash.len() as u32,
                signature.as_mut_ptr(),
                signature.len() as u32,
                0,
            ) == 0;
        if is_key {
            BCryptDestroyKey(imported);
        }
        BCryptCloseAlgorithmProvider(algorithm, 0);
        is_signed
    }
}

fn two_numbers(hex: &str) -> Option<Vec<u8>> {
    let is_hex = hex.bytes().all(|digit| digit.is_ascii_hexdigit());
    if !is_hex || hex.len() != 4 * NUMBER {
        return None;
    }
    hex.as_bytes()
        .chunks(2)
        .map(|digits| u8::from_str_radix(str::from_utf8(digits).ok()?, 16).ok())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::is_valid;

    // Made once with `setup/sign-update.js`, and the private half was thrown away.
    const KEY: &str = "7b1f068a2cf34000e602245ff0ef31b1dd060b226fd7fde9f30b478d3ac5b83a3e547757d35ea177e0ba9e67b84f3cea4acb59cf8c03527dfabcd9aae468c9a4";
    const SIGNED: &[u8] = b"9.9.9\nhttps://example.com/setup.exe\n00";
    const SIGNATURE: &str = "c74d1c3963df9d5700e7377abe0c8e85a3ea6237565279bd15cd443ad94d281ff103d3417303dc6c5b34ee4060798cdd4d0ffd2256f4d6fbf7ac1337ffd48784";

    #[test]
    fn accepts_only_what_was_signed() {
        assert!(is_valid(KEY, SIGNED, SIGNATURE));
        assert!(!is_valid(
            KEY,
            b"9.9.8\nhttps://example.com/setup.exe\n00",
            SIGNATURE
        ));
    }

    #[test]
    fn refuses_another_key_and_broken_text() {
        let other = |hex: &str| format!("{}{}", &hex[1..], &hex[..1]);
        assert!(!is_valid(&other(KEY), SIGNED, SIGNATURE));
        assert!(!is_valid(KEY, SIGNED, &other(SIGNATURE)));
        assert!(!is_valid(KEY, SIGNED, ""));
        assert!(!is_valid("", SIGNED, SIGNATURE));
        assert!(!is_valid(KEY, SIGNED, &"+1".repeat(64)));
    }
}
