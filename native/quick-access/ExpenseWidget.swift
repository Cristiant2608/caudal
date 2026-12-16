import SwiftUI
import WidgetKit
import AppIntents

struct ExpenseWidgetConfiguration: WidgetConfigurationIntent {
    static var title: LocalizedStringResource = "Accesos de Caudal"
    static var description = IntentDescription("Copia un enlace desde Accesos rápidos en Caudal y pégalo aquí.")
    @Parameter(title: "Nombre del primer acceso", default: "Mi gasto") var firstName: String
    @Parameter(title: "Enlace del primer acceso") var firstLink: String?
    @Parameter(title: "Nombre del segundo acceso", default: "Otro gasto") var secondName: String
    @Parameter(title: "Enlace del segundo acceso") var secondLink: String?
}

private let newExpenseURL = URL(string: "__CAUDAL_SCHEME__://quick/expense?v=1")!
private let templatesURL = URL(string: "__CAUDAL_SCHEME__://quick/templates?v=1")!

// Caudal Obsidian + Emerald visual tokens (#10B981 / #0B0E11)
private let caudalEmerald = Color(red: 0.063, green: 0.725, blue: 0.506)
private let caudalObsidian = Color(red: 0.043, green: 0.055, blue: 0.067)
private let caudalSurface = Color(red: 0.094, green: 0.118, blue: 0.149)
private let caudalTextPrimary = Color.white
private let caudalTextSecondary = Color(red: 0.580, green: 0.639, blue: 0.722)

// Widgets hold links and user-supplied labels only. They never read the app's
// credentials, transaction data or private storage, and require no App Group.
private func templateURL(_ value: String?) -> URL? {
    guard let value, let url = URL(string: value),
          url.scheme == "__CAUDAL_SCHEME__", url.host == "quick", url.path == "/expense",
          url.user == nil, url.password == nil, url.port == nil, url.fragment == nil,
          let components = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return nil }
    let items = components.queryItems ?? []
    guard items.count == 2,
          items.filter({ $0.name == "v" && $0.value == "1" }).count == 1,
          let identifier = items.first(where: { $0.name == "templateId" })?.value,
          identifier.range(of: "^[a-zA-Z0-9-]{1,64}$", options: .regularExpression) != nil else { return nil }
    return url
}

struct ExpenseWidgetEntry: TimelineEntry {
    let date: Date
    let configuration: ExpenseWidgetConfiguration
}

struct ExpenseWidgetProvider: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> ExpenseWidgetEntry {
        ExpenseWidgetEntry(date: .now, configuration: ExpenseWidgetConfiguration())
    }
    func snapshot(for configuration: ExpenseWidgetConfiguration, in context: Context) async -> ExpenseWidgetEntry {
        ExpenseWidgetEntry(date: .now, configuration: configuration)
    }
    func timeline(for configuration: ExpenseWidgetConfiguration, in context: Context) async -> Timeline<ExpenseWidgetEntry> {
        Timeline(entries: [ExpenseWidgetEntry(date: .now, configuration: configuration)], policy: .never)
    }
}

struct ExpenseWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: ExpenseWidgetEntry

    var body: some View {
        let first = templateURL(entry.configuration.firstLink)
        let second = templateURL(entry.configuration.secondLink)
        switch family {
        case .accessoryCircular:
            ZStack {
                AccessoryWidgetBackground()
                Image(systemName: "plus")
                    .font(.title2.weight(.bold))
                    .widgetAccentable()
            }
            .widgetURL(first ?? newExpenseURL)
            .containerBackground(.clear, for: .widget)
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 2) {
                Label("Caudal", systemImage: "plus.circle.fill")
                    .font(.headline)
                    .widgetAccentable()
                Text(first == nil ? "Nuevo movimiento" : entry.configuration.firstName)
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
            .widgetURL(first ?? newExpenseURL)
            .containerBackground(.clear, for: .widget)
        case .systemSmall:
            VStack(alignment: .leading, spacing: 10) {
                Text("Caudal")
                    .font(.caption.bold())
                    .foregroundStyle(caudalTextSecondary)
                Spacer(minLength: 0)
                Image(systemName: "plus.circle.fill")
                    .font(.largeTitle)
                    .foregroundStyle(caudalEmerald)
                Text(first == nil ? "Nuevo movimiento" : entry.configuration.firstName)
                    .font(.headline)
                    .foregroundStyle(caudalTextPrimary)
                    .lineLimit(1)
                Text("Revisar y guardar")
                    .font(.caption)
                    .foregroundStyle(caudalTextSecondary)
                    .lineLimit(1)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
            .widgetURL(first ?? newExpenseURL)
            .containerBackground(caudalObsidian, for: .widget)
        default:
            VStack(alignment: .leading, spacing: 12) {
                Text("Caudal")
                    .font(.caption.bold())
                    .foregroundStyle(caudalTextSecondary)
                Link(destination: newExpenseURL) {
                    Label("Nuevo movimiento", systemImage: "plus.circle.fill")
                        .font(.headline)
                        .foregroundStyle(caudalEmerald)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.vertical, 6)
                        .padding(.horizontal, 10)
                        .background(caudalSurface, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                }
                HStack(spacing: 12) {
                    Link(destination: first ?? templatesURL) {
                        Label(first == nil ? "Plantillas" : entry.configuration.firstName, systemImage: "bolt.fill")
                            .font(.subheadline)
                            .foregroundStyle(caudalTextPrimary)
                            .lineLimit(1)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    if let second {
                        Link(destination: second) {
                            Text(entry.configuration.secondName)
                                .font(.subheadline)
                                .foregroundStyle(caudalTextSecondary)
                                .lineLimit(1)
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }
                    }
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
            .widgetURL(newExpenseURL)
            .containerBackground(caudalObsidian, for: .widget)
        }
    }
}

@main
struct CaudalExpenseWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "CaudalExpenseWidget", intent: ExpenseWidgetConfiguration.self, provider: ExpenseWidgetProvider()) { entry in
            ExpenseWidgetView(entry: entry)
        }
        .configurationDisplayName("Captura rápida")
        .description("Prepara un gasto, ingreso o transferencia de Caudal.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryCircular, .accessoryRectangular])
    }
}
