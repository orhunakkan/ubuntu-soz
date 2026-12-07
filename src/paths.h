#pragma once

#include <QString>

// Every file soz reads or writes, in one place so the daemon, the client
// and the switch agree on them. The GNOME Shell extension reads the same
// runtime files.
namespace Paths {

// $XDG_RUNTIME_DIR/soz: the socket and the live state the extension watches.
// Cleared at logout; `soz login` turns dictation back on at the next login.
QString runtimeDir();
QString socket();
QString enabledFile();   // "1" while dictation owns the keys
QString phaseFile();     // idle | loading | recording | transcribing | error
QString languageFile();  // en | tr: the current or last recording's language
QString lastFile();      // the most recent dictation as JSON

// ~/.local/share/soz/models
QString modelDir();
QString modelFile();

// Writes text beside the target and renames it into place, so the
// extension's file watcher never reads a half-written file.
bool writeAtomically(const QString &path, const QByteArray &data);

}
