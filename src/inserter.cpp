#include "inserter.h"

#include <QDBusConnection>
#include <QDBusMessage>
#include <QDBusPendingCallWatcher>
#include <QDBusPendingReply>

namespace {

const QString kService = QStringLiteral("org.gnome.Shell");
const QString kPath = QStringLiteral("/io/github/orhunakkan/Soz");
const QString kInterface = QStringLiteral("io.github.orhunakkan.Soz");

const QString kNotRunning = QStringLiteral(
    "The soz GNOME Shell extension isn't running, so soz can't type. "
    "Log out and back in after installing, and check `gnome-extensions info soz@orhunakkan.github.io`.");

}

namespace Inserter {

void type(const QString &text, QObject *context, Done done) {
    if (text.isEmpty()) {
        done(QString(), QStringLiteral("none"));
        return;
    }
    QDBusMessage call = QDBusMessage::createMethodCall(kService, kPath, kInterface, QStringLiteral("Insert"));
    call << text;
    auto *watcher = new QDBusPendingCallWatcher(QDBusConnection::sessionBus().asyncCall(call, 5000), context);
    QObject::connect(watcher, &QDBusPendingCallWatcher::finished, context, [watcher, done] {
        watcher->deleteLater();
        const QDBusPendingReply<QString> reply = *watcher;
        if (!reply.isError()) {
            done(QString(), reply.value());
            return;
        }
        const QString name = reply.error().name();
        if (name == QLatin1String("org.freedesktop.DBus.Error.UnknownMethod") ||
            name == QLatin1String("org.freedesktop.DBus.Error.UnknownObject") ||
            name == QLatin1String("org.freedesktop.DBus.Error.ServiceUnknown"))
            done(kNotRunning, QString());
        else
            done(reply.error().message(), QString());
    });
}

bool available() {
    const QDBusMessage call = QDBusMessage::createMethodCall(
        kService, kPath, QStringLiteral("org.freedesktop.DBus.Introspectable"), QStringLiteral("Introspect"));
    const QDBusMessage reply = QDBusConnection::sessionBus().call(call, QDBus::Block, 2000);
    return reply.type() == QDBusMessage::ReplyMessage && !reply.arguments().isEmpty() &&
           reply.arguments().first().toString().contains(kInterface);
}

}
