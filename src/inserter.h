#pragma once

#include <QObject>
#include <QString>

#include <functional>

// Types the dictation into the focused window through soz's GNOME Shell
// extension, which commits it through the input method (any letters, any
// keyboard layout) or, for apps without one, pastes it and puts the
// clipboard back. GNOME offers no other way to type into another window.
namespace Inserter {

// Called with an empty error on success, and with how the text went in:
// "commit", "paste" or "none".
using Done = std::function<void(const QString &error, const QString &method)>;

// Asynchronous, so the service keeps answering the keys meanwhile.
void type(const QString &text, QObject *context, Done done);

// Whether the extension is running in the shell.
bool available();

}
