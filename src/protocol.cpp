#include "protocol.h"

#include "language.h"

#include <QStringList>

namespace Protocol {

Request parse(const QByteArray &line) {
    Request request;
    const QStringList tokens = QString::fromUtf8(line).split(QLatin1Char(' '), Qt::SkipEmptyParts);
    if (tokens.isEmpty()) {
        request.error = QStringLiteral("Empty command.");
        return request;
    }

    const QString &command = tokens.first();
    const bool takesLanguage = command == QLatin1String("start") || command == QLatin1String("toggle");
    const bool takesNothing = command == QLatin1String("stop") || command == QLatin1String("cancel") ||
                              command == QLatin1String("status");
    if (!takesLanguage && !takesNothing) {
        request.error = QStringLiteral("Unknown command: %1").arg(command);
        return request;
    }
    if (tokens.size() > (takesLanguage ? 2 : 1)) {
        request.error = QStringLiteral("Too many arguments for %1: %2").arg(command, QString::fromUtf8(line));
        return request;
    }

    if (takesLanguage) {
        const QString language = tokens.size() > 1 ? tokens.at(1) : Language::defaultLanguage();
        if (!Language::isSupported(language)) {
            request.error = QStringLiteral("Unknown language: %1").arg(language);
            return request;
        }
        request.language = language;
    }
    request.command = command;
    return request;
}

}
