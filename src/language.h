#pragma once

#include <QString>

#include <cstring>

// The languages soz dictates, chosen by the key, never detected: Right Alt
// dictates English and Alt + Space Turkish. The GNOME Shell extension keeps
// the same set in its LANGUAGES table.
namespace Language {

// ISO 639-1 codes, lower case. Plain C strings, so the CLI's fast path can
// check a code before Qt starts.
inline constexpr const char *kCodes[] = {"en", "tr"};

inline bool isSupported(const char *code) {
    for (const char *known : kCodes)
        if (std::strcmp(code, known) == 0)
            return true;
    return false;
}

inline bool isSupported(const QString &code) { return isSupported(code.toLatin1().constData()); }

// What a dictation key, or `soz start` without --lang, records in.
inline QString defaultLanguage() { return QStringLiteral("en"); }

inline QString displayName(const QString &code) {
    if (code == QLatin1String("en"))
        return QStringLiteral("English");
    if (code == QLatin1String("tr"))
        return QStringLiteral("Turkish");
    return code;
}

}
