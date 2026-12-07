#include "switcher.h"

#include "inserter.h"
#include "paths.h"

#include <QFile>
#include <QFileInfo>
#include <QProcess>

#include <cstdio>

namespace {

QString readFile(const QString &path) {
    QFile file(path);
    if (!file.open(QIODevice::ReadOnly))
        return QString();
    return QString::fromUtf8(file.readAll()).trimmed();
}

void systemctl(const char *action) {
    QProcess process;
    process.start(QStringLiteral("systemctl"), {QStringLiteral("--user"), QString::fromLatin1(action),
                                                QStringLiteral("--no-block"), QStringLiteral("soz.service")});
    process.waitForFinished(15000);
}

}

namespace Switcher {

bool enabled() { return readFile(Paths::enabledFile()) == QLatin1String("1"); }

int on() {
    if (!QFileInfo::exists(Paths::modelFile())) {
        fprintf(stderr, "The speech model is missing (%s). Run `soz download` first.\n",
                qPrintable(Paths::modelFile()));
        return 1;
    }
    // Loading the model takes about half a second; recording works meanwhile.
    systemctl("start");
    Paths::writeAtomically(Paths::enabledFile(), "1");
    printf("on\n");
    if (!Inserter::available())
        fprintf(stderr, "The soz GNOME Shell extension isn't running yet, so the keys won't work. "
                        "Log out and back in once after installing.\n");
    return 0;
}

int off(bool quiet) {
    systemctl("stop");
    Paths::writeAtomically(Paths::enabledFile(), "0");
    QFile::remove(Paths::phaseFile());
    if (!quiet)
        printf("off\n");
    return 0;
}

int toggle() { return enabled() ? off(false) : on(); }

int login() {
    if (!QFileInfo::exists(Paths::modelFile())) {
        Paths::writeAtomically(Paths::enabledFile(), "0");
        fprintf(stderr, "soz stays off: the speech model is missing (%s). Run `soz download`.\n",
                qPrintable(Paths::modelFile()));
        return 0;
    }
    // As on(), but quiet: the shell may still be starting, so the
    // extension's absence means nothing yet. It picks up `enabled` when it
    // starts, or through its file monitor if it is already running.
    systemctl("start");
    Paths::writeAtomically(Paths::enabledFile(), "1");
    return 0;
}

int printState() {
    const QString phase = readFile(Paths::phaseFile());
    printf("%s %s\n", enabled() ? "on" : "off", qPrintable(phase.isEmpty() ? QStringLiteral("stopped") : phase));
    return 0;
}

}
