#include <QTemporaryDir>
#include <QtTest>

#include "language.h"
#include "paths.h"
#include "protocol.h"
#include "text.h"
#include "wav.h"

class SozTests : public QObject {
    Q_OBJECT

private slots:
    void cleanTrimsAndCollapses() {
        QCOMPARE(Text::clean(QStringLiteral("  Merhaba,   nasılsın?\n"), QStringLiteral("tr")),
                 QStringLiteral("Merhaba, nasılsın?"));
    }

    void cleanKeepsTurkishLetters() {
        const QString text = QStringLiteral("Çağrı ılık şöyle güzel İstanbul");
        QCOMPARE(Text::clean(text, QStringLiteral("tr")), text);
    }

    void cleanDropsSilenceCaptions() {
        QCOMPARE(Text::clean(QStringLiteral(" Altyazı M.K."), QStringLiteral("tr")), QString());
        QCOMPARE(Text::clean(QStringLiteral("İzlediğiniz için teşekkürler."), QStringLiteral("tr")), QString());
        QCOMPARE(Text::clean(QStringLiteral(" ... "), QStringLiteral("tr")), QString());
    }

    void cleanKeepsRealSentencesMentioningCaptions() {
        const QString text = QStringLiteral("Altyazı dosyasını yarın göndereceğim.");
        QCOMPARE(Text::clean(text, QStringLiteral("tr")), text);
    }

    void cleanDropsEnglishSilenceCaptions() {
        const QString en = QStringLiteral("en");
        QCOMPARE(Text::clean(QStringLiteral(" Thanks for watching!"), en), QString());
        QCOMPARE(Text::clean(QStringLiteral("Thank you for watching."), en), QString());
        QCOMPARE(Text::clean(QStringLiteral(" Please subscribe."), en), QString());
        QCOMPARE(Text::clean(QStringLiteral("Subtitles by the Amara.org community"), en), QString());
        QCOMPARE(Text::clean(QStringLiteral(" ... "), en), QString());
    }

    void cleanKeepsRealEnglish() {
        const QString en = QStringLiteral("en");
        QCOMPARE(Text::clean(QStringLiteral(" Ask not what your   country can do for you."), en),
                 QStringLiteral("Ask not what your country can do for you."));
        // Short replies people really dictate, though Whisper also invents them.
        QCOMPARE(Text::clean(QStringLiteral(" Thank you."), en), QStringLiteral("Thank you."));
        QCOMPARE(Text::clean(QStringLiteral(" you"), en), QStringLiteral("you"));
        QCOMPARE(Text::clean(QStringLiteral("Thanks for watching the kids tonight."), en),
                 QStringLiteral("Thanks for watching the kids tonight."));
    }

    void cleanListsBelongToTheirLanguage() {
        // A caption is dropped only in the language it is a caption of.
        QCOMPARE(Text::clean(QStringLiteral("Altyazı M.K."), QStringLiteral("en")), QStringLiteral("Altyazı M.K."));
        QCOMPARE(Text::clean(QStringLiteral("Thanks for watching!"), QStringLiteral("tr")),
                 QStringLiteral("Thanks for watching!"));
    }

    void languagesAreEnglishAndTurkish() {
        QVERIFY(Language::isSupported(QStringLiteral("en")));
        QVERIFY(Language::isSupported("tr"));
        QVERIFY(!Language::isSupported(QStringLiteral("de")));
        QVERIFY(!Language::isSupported(QStringLiteral("EN")));
        QVERIFY(!Language::isSupported(QString()));
        QCOMPARE(Language::defaultLanguage(), QStringLiteral("en"));
        QCOMPARE(Language::displayName(QStringLiteral("tr")), QStringLiteral("Turkish"));
    }

    void protocolStartDefaultsToEnglish() {
        const Protocol::Request r = Protocol::parse("start");
        QCOMPARE(r.error, QString());
        QCOMPARE(r.command, QStringLiteral("start"));
        QCOMPARE(r.language, QStringLiteral("en"));
    }

    void protocolTakesALanguage() {
        Protocol::Request r = Protocol::parse("start en");
        QCOMPARE(r.command, QStringLiteral("start"));
        QCOMPARE(r.language, QStringLiteral("en"));
        r = Protocol::parse("toggle tr");
        QCOMPARE(r.error, QString());
        QCOMPARE(r.command, QStringLiteral("toggle"));
        QCOMPARE(r.language, QStringLiteral("tr"));
        r = Protocol::parse("toggle");
        QCOMPARE(r.language, QStringLiteral("en"));
    }

    void protocolRejectsUnknownLanguages() {
        const Protocol::Request r = Protocol::parse("start xx");
        QCOMPARE(r.command, QString());
        QCOMPARE(r.error, QStringLiteral("Unknown language: xx"));
    }

    void protocolPlainCommands() {
        for (const char *command : {"stop", "cancel", "status"}) {
            const Protocol::Request r = Protocol::parse(command);
            QCOMPARE(r.error, QString());
            QCOMPARE(r.command, QString::fromLatin1(command));
            QCOMPARE(r.language, QString());
        }
    }

    void protocolRejectsExtraTokens() {
        // Documented in protocol.h: an argument a command doesn't take is an
        // error, not ignored.
        QVERIFY(!Protocol::parse("stop extra").error.isEmpty());
        QVERIFY(Protocol::parse("stop extra").command.isEmpty());
        QVERIFY(!Protocol::parse("start en tr").error.isEmpty());
    }

    void protocolRejectsEmptyAndUnknown() {
        QCOMPARE(Protocol::parse("").error, QStringLiteral("Empty command."));
        QCOMPARE(Protocol::parse("   ").error, QStringLiteral("Empty command."));
        QCOMPARE(Protocol::parse("dance").error, QStringLiteral("Unknown command: dance"));
    }

    void wavHeaderAndSamples() {
        const QByteArray wav = Wav::encode({0.0f, 1.0f, -2.0f}, 16000);
        QCOMPARE(wav.size(), 44 + 6);
        QVERIFY(wav.startsWith("RIFF"));
        QCOMPARE(wav.mid(8, 8), QByteArray("WAVEfmt "));
        QCOMPARE(qFromLittleEndian<quint32>(wav.constData() + 24), quint32(16000));
        QCOMPARE(qFromLittleEndian<qint16>(wav.constData() + 44), qint16(0));
        QCOMPARE(qFromLittleEndian<qint16>(wav.constData() + 46), qint16(32767));
        // Clipped, not wrapped.
        QCOMPARE(qFromLittleEndian<qint16>(wav.constData() + 48), qint16(-32767));
    }

    void resamplePassesMono16k() {
        const QVector<float> in{0.1f, 0.2f, 0.3f};
        QCOMPARE(Text::resample(in, 16000, 1), in);
    }

    void resampleMixesStereo() {
        const QVector<float> in{1.0f, 0.0f, 0.5f, 0.5f};
        QCOMPARE(Text::resample(in, 16000, 2), (QVector<float>{0.5f, 0.5f}));
    }

    void resampleAveragesDown() {
        // 48 kHz to 16 kHz: every output sample is the mean of three inputs.
        const QVector<float> in{0.0f, 0.3f, 0.6f, 1.0f, 1.0f, 1.0f};
        const QVector<float> out = Text::resample(in, 48000, 1);
        QCOMPARE(out.size(), 2);
        QVERIFY(qAbs(out[0] - 0.3f) < 1e-6f);
        QVERIFY(qAbs(out[1] - 1.0f) < 1e-6f);
    }

    void resampleRejectsNonsense() {
        QVERIFY(Text::resample({1.0f}, 0, 1).isEmpty());
        QVERIFY(Text::resample({1.0f}, 16000, 0).isEmpty());
    }

    void trimDropsSilence() {
        QVERIFY(Text::trimSilence(QVector<float>(16000, 0.0f)).isEmpty());
        QVector<float> hiss(16000);
        for (int i = 0; i < hiss.size(); ++i)
            hiss[i] = (i % 2 ? 0.001f : -0.001f);
        QVERIFY(Text::trimSilence(hiss).isEmpty());
    }

    void trimKeepsSpeechWithMargins() {
        // 1 s silence, 0.5 s "speech", 1 s silence.
        QVector<float> audio(16000 * 5 / 2, 0.0f);
        for (int i = 16000; i < 16000 + 8000; ++i)
            audio[i] = (i % 40 < 20) ? 0.3f : -0.3f;
        const QVector<float> out = Text::trimSilence(audio);
        // 250 ms before + 500 ms speech + 300 ms after.
        QCOMPARE(out.size(), qsizetype(4000 + 8000 + 4800));
        QCOMPARE(out[4000], 0.3f);
    }

    void trimKeepsQuietSpeech() {
        QVector<float> audio(16000, 0.0f);
        for (int i = 4000; i < 12000; ++i)
            audio[i] = (i % 40 < 20) ? 0.02f : -0.02f;
        QVERIFY(!Text::trimSilence(audio).isEmpty());
    }

    void pathsFollowXdg() {
        QTemporaryDir dir;
        qputenv("XDG_RUNTIME_DIR", dir.path().toUtf8());
        qputenv("XDG_DATA_HOME", (dir.path() + "/data").toUtf8());
        qunsetenv("SOZ_MODEL");
        qunsetenv("SOZ_MODEL_DIR");
        QCOMPARE(Paths::socket(), dir.path() + "/soz/soz.sock");
        QCOMPARE(Paths::enabledFile(), dir.path() + "/soz/enabled");
        QCOMPARE(Paths::phaseFile(), dir.path() + "/soz/phase");
        QCOMPARE(Paths::languageFile(), dir.path() + "/soz/language");
        QCOMPARE(Paths::modelFile(), dir.path() + "/data/soz/models/ggml-large-v3-turbo-q8_0.bin");
    }

    void modelOverrides() {
        qputenv("SOZ_MODEL_DIR", "/models");
        QCOMPARE(Paths::modelFile(), QStringLiteral("/models/ggml-large-v3-turbo-q8_0.bin"));
        qputenv("SOZ_MODEL", "/elsewhere/tiny.bin");
        QCOMPARE(Paths::modelFile(), QStringLiteral("/elsewhere/tiny.bin"));
        qunsetenv("SOZ_MODEL");
        qunsetenv("SOZ_MODEL_DIR");
    }

    void writeAtomicallyReplaces() {
        QTemporaryDir dir;
        const QString path = dir.path() + "/a/b/phase";
        QVERIFY(Paths::writeAtomically(path, "idle"));
        QVERIFY(Paths::writeAtomically(path, "recording"));
        QFile file(path);
        QVERIFY(file.open(QIODevice::ReadOnly));
        QCOMPARE(file.readAll(), QByteArray("recording"));
    }
};

QTEST_GUILESS_MAIN(SozTests)
#include "soz_tests.moc"
