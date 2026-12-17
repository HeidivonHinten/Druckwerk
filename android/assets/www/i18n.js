'use strict';
/* Mehrsprachigkeit (v2.4). Deutsch ist Ausgangssprache und
   Standard; alle Oberflächentexte stehen im Code auf Deutsch.
   Architektur ohne Umbau der Render-Funktionen:
   1) t(key, params) für neue/zentrale Texte (Einstellungen-
      Sprachauswahl, Benachrichtigungen, Server-Weboberfläche).
   2) DOM-Schicht applyI18n(root) + MutationObserver: übersetzt
      vorhandene deutsche Textknoten und Attribute (placeholder,
      title, aria-label) exakt über Tabellen DE -> Zielsprache,
      mit Muster-Regeln für Texte mit Zahlen/°C/mm. Originale
      werden gemerkt, Sprachwechsel wirkt sofort und ist
      umkehrbar (auch zurück auf Deutsch), ohne Neustart.
   Fehlende Übersetzung -> Englisch; unbekannter Text bleibt
   deutsch statt kaputt. Eigennamen (Anycubic, Home
   Assistant, ACE/AMS, STL/G-Code) bleiben unübersetzt.
   Auswahl: localStorage 'druckarchiv.language' (JSON-String wie
   beim Theme, Werte: system|de|en|es|fr|it|pl|nl|tr).
   Hooks für den Koordinator stehen im Bericht; kurz:
   - index.html: <script src="i18n.js"></script> VOR app.js
     (nach library.js reicht; am sichersten direkt vor app.js,
     nach manual.js/server.js).
   - Start: initI18n() einmal nach dem ersten Render (oder
     davor; Observer fängt spätere Renders), Einstellungen:
     <select id="set-language"> mit languageOptions() füllen,
     change -> setLanguage(el.value).
   - Java-Benachrichtigungen/Server: t() mit den Schlüsseln
     notify.* / server.* (Texte unten), Sprache per
     currentLanguage() an die Bridge geben. */

var I18N_STORAGE_KEY = 'druckarchiv.language';
var I18N_LANGUAGES = ['de', 'en', 'es', 'fr', 'it', 'pl', 'nl', 'tr'];
var I18N_LANGUAGE_NAMES = {
  system: 'Systemsprache', de: 'Deutsch', en: 'English',
  es: 'Español', fr: 'Français', it: 'Italiano', pl: 'Polski',
  nl: 'Nederlands', tr: 'Türkçe'
};
/* Dezimaltrennzeichen: Komma außer Englisch (Punkt). */
var I18N_DECIMAL = { de: ',', en: '.', es: ',', fr: ',',
  it: ',', pl: ',', nl: ',', tr: ',' };

/* Kern-Tabelle: [Deutsch, en, es, fr, it, pl, nl, tr].
   Alle Sprachen vollständig für Menü/Bibliothek/Favoriten/
   Drucker/Mehr/Einstellungen, Slicer-Gruppen + Schnellfelder,
   Generator-Vorlagen/Maße, Handbuch-Kapitel, Dialoge, Server. */
var I18N_CORE = [
['Bibliothek','Library','Biblioteca','Bibliothèque','Libreria','Biblioteka','Bibliotheek','Kütüphane'],
['Modell suchen','Search models','Buscar modelos','Rechercher des modèles','Cerca modelli','Szukaj modeli','Modellen zoeken','Model ara'],
['Modell erstellen','Create model','Crear modelo','Créer un modèle','Crea modello','Twórz model','Model maken','Model oluştur'],
['Favoriten','Favorites','Favoritos','Favoris','Preferiti','Ulubione','Favorieten','Favoriler'],
['Drucker','Printer','Impresora','Imprimante','Stampante','Drukarka','Printer','Yazıcı'],
['Mehr','More','Más','Plus','Altro','Więcej','Meer','Daha fazla'],
['Schnellzugriff','Quick access','Acceso rápido','Accès rapide','Accesso rapido','Szybki dostęp','Snelle toegang','Hızlı erişim'],
['Datei importieren','Import file','Importar archivo','Importer un fichier','Importa file','Importuj plik','Bestand importeren','Dosya içe aktar'],
['Teile-Generator','Part generator','Generador de piezas','Générateur de pièces','Generatore di parti','Generator części','Onderdelengenerator','Parça oluşturucu'],
['Druckplatte','Build plate','Placa de impresión','Plateau d’impression','Piatto di stampa','Płyta robocza','Bouwplaat','Baskı tablası'],
['Filament-Spulen','Filament spools','Bobinas de filamento','Bobines de filament','Bobine di filamento','Szpule filamentu','Filamentspoelen','Filament makaraları'],
['Druck-Verlauf','Print history','Historial de impresión','Historique d’impression','Cronologia di stampa','Historia drukowania','Printgeschiedenis','Baskı geçmişi'],
['Sicherung','Backup','Copia de seguridad','Sauvegarde','Backup','Kopia zapasowa','Back-up','Yedek'],
['Einstellungen','Settings','Ajustes','Réglages','Impostazioni','Ustawienia','Instellingen','Ayarlar'],
['Handbuch','Manual','Manual','Manuel','Manuale','Instrukcja','Handleiding','Kılavuz'],
/* v2.5.3 Einfach/Experte + Hauptwege */
['Start','Home','Inicio','Accueil','Home','Start','Start','Başlangıç'],
['Alle','All','Todo','Tout','Tutto','Wszystkie','Alles','Tümü'],
['Importieren','Import','Importar','Importer','Importa','Importuj','Importeren','İçe aktar'],
['Verlauf','History','Historial','Historique','Cronologia','Historia','Geschiedenis','Geçmiş'],
['Plattformen','Platforms','Plataformas','Plateformes','Piattaforme','Platformy','Platforms','Platformlar'],
['Generator','Generator','Generador','Générateur','Generatore','Generator','Generator','Oluşturucu'],
['Baukasten','Builder','Constructor','Constructeur','Costruttore','Konstruktor','Bouwset','Yapı seti'],
['Schneller Slicer','Fast slicer','Laminador rápido','Slicer rapide','Slicer rapido','Szybki slicer','Snelle slicer','Hızlı dilimleyici'],
['Alle 525 Einstellungen','All 525 settings','Los 525 ajustes','Les 525 réglages','Tutte le 525 impostazioni','Wszystkie 525 ustawień','Alle 525 instellingen','525 ayarın tümü'],
['Slicer mit allen 525 Einstellungen','Slicer with all 525 settings','Laminador con los 525 ajustes','Slicer avec les 525 réglages','Slicer con tutte le 525 impostazioni','Slicer ze wszystkimi 525 ustawieniami','Slicer met alle 525 instellingen','525 ayarın tümüyle dilimleyici'],
['Slicer auswählen','Choose slicer','Elegir laminador','Choisir le slicer','Scegli slicer','Wybierz slicer','Slicer kiezen','Dilimleyici seç'],
['3D-Ansicht','3D view','Vista 3D','Vue 3D','Vista 3D','Widok 3D','3D-weergave','3D görünüm'],
['Druckplatte 3D','3D build plate','Placa 3D','Plateau 3D','Piatto 3D','Płyta 3D','3D-bouwplaat','3D tabla'],
['Bekannte Slicer','Known slicers','Laminadores conocidos','Slicers connus','Slicer noti','Znane slicery','Bekende slicers','Bilinen dilimleyiciler'],
['Slicer wählen','Choose slicer','Elegir laminador','Choisir le slicer','Scegli slicer','Wybierz slicer','Slicer kiezen','Dilimleyici seç'],
['G-Code','G-code','G-code','G-code','G-code','G-code','G-code','G-code'],
['Home Assistant','Home Assistant','Home Assistant','Home Assistant','Home Assistant','Home Assistant','Home Assistant','Home Assistant'],
['Anycubic','Anycubic','Anycubic','Anycubic','Anycubic','Anycubic','Anycubic','Anycubic'],
['Server','Server','Servidor','Serveur','Server','Serwer','Server','Sunucu'],
['Über die App','About the app','Acerca de la app','À propos de l’app','Informazioni sull’app','O aplikacji','Over de app','Uygulama hakkında'],
['Einfach','Easy','Fácil','Simple','Facile','Łatwy','Eenvoudig','Kolay'],
['Experte','Expert','Experto','Expert','Esperto','Ekspert','Expert','Uzman'],
['Modelle finden','Find models','Buscar modelos','Trouver des modèles','Trova modelli','Znajdź modele','Modellen vinden','Model bul'],
['Teile erstellen','Create parts','Crear piezas','Créer des pièces','Crea parti','Twórz części','Onderdelen maken','Parça oluştur'],
['Handy','Phone','Móvil','Téléphone','Telefono','Telefon','Telefoon','Telefon'],
['PC','PC','PC','PC','PC','PC','Pc','PC'],
['PC verbinden','Connect PC','Conectar PC','Connecter le PC','Collega PC','Połącz PC','Pc verbinden','PC bağla'],
['Zum Handy-Server','To the phone server','Al servidor del móvil','Vers le serveur du téléphone','Al server del telefono','Do serwera telefonu','Naar de telefoonserver','Telefon sunucusuna'],
['Handy / PC verbinden','Connect phone / PC','Conectar móvil / PC','Connecter téléphone / PC','Collega telefono / PC','Połącz telefon / PC','Telefoon / pc verbinden','Telefon / PC bağla'],
['Hilfe / Handbuch','Help / Manual','Ayuda / Manual','Aide / Manuel','Aiuto / Manuale','Pomoc / Instrukcja','Help / Handleiding','Yardım / Kılavuz'],
['Experte ansehen','View expert','Ver experto','Voir expert','Vedi esperto','Zobacz eksperta','Expert bekijken','Uzmanı gör'],
['Einfach ansehen','View easy','Ver fácil','Voir simple','Vedi facile','Zobacz łatwy','Eenvoudig bekijken','Kolayı gör'],
['Wie soll die App aussehen?','How should the app look?','¿Cómo debe verse la app?','Comment doit être l’app ?','Come deve apparire l’app?','Jak ma wyglądać aplikacja?','Hoe moet de app eruitzien?','Uygulama nasıl görünsün?'],
['Einfach oder Experte','Easy or expert','Fácil o experto','Simple ou expert','Facile o esperto','Łatwy czy ekspert','Eenvoudig of expert','Kolay mı uzman mı'],
['Was möchtest du machen? Tippe einfach auf eine große Karte.','What would you like to do? Just tap a big card.','¿Qué quieres hacer? Toca una tarjeta grande.','Que veux-tu faire ? Touche une grande carte.','Cosa vuoi fare? Tocca una scheda grande.','Co chcesz zrobić? Dotknij dużej karty.','Wat wil je doen? Tik op een grote kaart.','Ne yapmak istersin? Büyük bir karta dokun.'],
['Deine Modelle ansehen und öffnen','View and open your models','Ver y abrir tus modelos','Voir et ouvrir tes modèles','Vedi e apri i tuoi modelli','Zobacz i otwórz modele','Je modellen bekijken en openen','Modellerini gör ve aç'],
['Suchen, Datei vom Handy holen oder Teil erstellen','Search, get a file from your phone or create a part','Buscar, traer un archivo del móvil o crear una pieza','Chercher, prendre un fichier du téléphone ou créer une pièce','Cerca, prendi un file dal telefono o crea una parte','Szukaj, pobierz plik z telefonu lub utwórz część','Zoeken, bestand van telefoon halen of onderdeel maken','Ara, telefondan dosya al veya parça oluştur'],
['Box, Haken, Winkel und mehr nach Maß','Box, hook, bracket and more to size','Caja, gancho, escuadra y más a medida','Boîte, crochet, équerre et plus sur mesure','Scatola, gancio, squadra e altro su misura','Pudełko, haczyk, kątownik i więcej na wymiar','Doos, haak, hoek en meer op maat','Kutu, kanca, köşebent ve daha fazlası ölçüde'],
['Modell für den Drucker vorbereiten','Prepare a model for the printer','Preparar un modelo para la impresora','Préparer un modèle pour l’imprimante','Prepara un modello per la stampante','Przygotuj model do drukarki','Model voor de printer voorbereiden','Modeli yazıcı için hazırla'],
['Status sehen und Drucker verbinden','See status and connect printer','Ver estado y conectar impresora','Voir l’état et connecter l’imprimante','Vedi stato e collega stampante','Zobacz status i połącz drukarkę','Status zien en printer verbinden','Durumu gör ve yazıcıyı bağla'],
['Am PC oder zweiten Handy weiterarbeiten','Continue on PC or a second phone','Seguir en PC o en otro móvil','Continuer sur PC ou un autre téléphone','Continua su PC o un altro telefono','Kontynuuj na PC lub drugim telefonie','Verder op pc of tweede telefoon','PC veya ikinci telefonda devam et'],
['Modell wählen','Choose model','Elegir modelo','Choisir le modèle','Scegli modello','Wybierz model','Model kiezen','Model seç'],
['Drucker & Filament','Printer & filament','Impresora y filamento','Imprimante et filament','Stampante e filamento','Drukarka i filament','Printer & filament','Yazıcı ve filament'],
['Normal','Normal','Normal','Normal','Normale','Normalnie','Normaal','Normal'],
['Fein','Fine','Fino','Fin','Fine','Dokładnie','Fijn','İnce'],
['Rand unten (Brim)','Brim at the bottom','Borde inferior (brim)','Bord en bas (brim)','Bordo sotto (brim)','Brim na dole','Rand onder (brim)','Altta kenar (brim)'],
['Weiter: Slicen','Next: Slice','Siguiente: Laminar','Suivant : Découper','Avanti: Affetta','Dalej: Tnij','Verder: Slicen','İleri: Dilimle'],
['Hilfe ansehen','View help','Ver ayuda','Voir l’aide','Vedi aiuto','Zobacz pomoc','Help bekijken','Yardımı gör'],
['Alles anzeigen','Show everything','Mostrar todo','Tout afficher','Mostra tutto','Pokaż wszystko','Alles tonen','Hepsini göster'],
['Menü öffnen','Open menu','Abrir menú','Ouvrir le menu','Apri menu','Otwórz menu','Menu openen','Menüyü aç'],
['Hauptmenü','Main menu','Menú principal','Menu principal','Menu principale','Menu główne','Hoofdmenu','Ana menü'],
['Navigation','Navigation','Navegación','Navigation','Navigazione','Nawigacja','Navigatie','Gezinme'],
['Abbrechen','Cancel','Cancelar','Annuler','Annulla','Anuluj','Annuleren','İptal'],
['Schließen','Close','Cerrar','Fermer','Chiudi','Zamknij','Sluiten','Kapat'],
['Löschen','Delete','Eliminar','Supprimer','Elimina','Usuń','Verwijderen','Sil'],
['Speichern','Save','Guardar','Enregistrer','Salva','Zapisz','Opslaan','Kaydet'],
['Teilen','Share','Compartir','Partager','Condividi','Udostępnij','Delen','Paylaş'],
['Slicen','Slice','Laminar','Découper','Affetta','Tnij','Slicen','Dilimle'],
['Zurück','Back','Atrás','Retour','Indietro','Wstecz','Terug','Geri'],
['Weiter','Next','Siguiente','Suivant','Avanti','Dalej','Volgende','İleri'],
['Ja','Yes','Sí','Oui','Sì','Tak','Ja','Evet'],
['Nein','No','No','Non','No','Nie','Nee','Hayır'],
['Fehler','Error','Error','Erreur','Errore','Błąd','Fout','Hata'],
['Warnung','Warning','Aviso','Avertissement','Avviso','Ostrzeżenie','Waarschuwing','Uyarı'],
['Hinweis','Note','Nota','Remarque','Nota','Uwaga','Opmerking','Not'],
['Fertig','Done','Listo','Terminé','Fatto','Gotowe','Klaar','Bitti'],
['An','On','Activado','Activé','Attivo','Wł.','Aan','Açık'],
['Aus','Off','Desactivado','Désactivé','Spento','Wył.','Uit','Kapalı'],
['Standard','Standard','Estándar','Standard','Standard','Standard','Standaard','Standart'],
['Klein','Small','Pequeño','Petit','Piccolo','Mały','Klein','Küçük'],
['Mittel','Medium','Mediano','Moyen','Medio','Średni','Middel','Orta'],
['Groß','Large','Grande','Grand','Grande','Duży','Groot','Büyük'],
['Stabil','Sturdy','Resistente','Robuste','Robusto','Stabilny','Stevig','Sağlam'],
['Sparsam','Economical','Económico','Économique','Economico','Oszczędny','Zuinig','Tasarruflu'],
['Suchen','Search','Buscar','Rechercher','Cerca','Szukaj','Zoeken','Ara'],
['Ordner','Folders','Carpetas','Dossiers','Cartelle','Foldery','Mappen','Klasörler'],
['Dateien','Files','Archivos','Fichiers','File','Pliki','Bestanden','Dosyalar'],
['Datei','File','Archivo','Fichier','File','Plik','Bestand','Dosya'],
['Name','Name','Nombre','Nom','Nome','Nazwa','Naam','Ad'],
['Größe','Size','Tamaño','Taille','Dimensione','Rozmiar','Grootte','Boyut'],
['Datum','Date','Fecha','Date','Data','Data','Datum','Tarih'],
['Sortierung','Sorting','Ordenación','Tri','Ordinamento','Sortowanie','Sortering','Sıralama'],
['Listenansicht','List view','Vista de lista','Vue liste','Vista elenco','Widok listy','Lijstweergave','Liste görünümü'],
['Rasteransicht','Grid view','Vista de cuadrícula','Vue grille','Vista griglia','Widok siatki','Rasterweergave','Izgara görünümü'],
['Statistik','Statistics','Estadísticas','Statistiques','Statistiche','Statystyka','Statistieken','İstatistik'],
['Ordnerübersicht','Folder overview','Resumen de carpetas','Aperçu des dossiers','Panoramica cartelle','Przegląd folderów','Mappenoverzicht','Klasör genel bakışı'],
['Vorschau schließen','Close preview','Cerrar vista previa','Fermer l’aperçu','Chiudi anteprima','Zamknij podgląd','Voorbeeld sluiten','Önizlemeyi kapat'],
['Ansicht zurücksetzen','Reset view','Restablecer vista','Réinitialiser la vue','Reimposta vista','Resetuj widok','Weergave resetten','Görünümü sıfırla'],
['Datei teilen','Share file','Compartir archivo','Partager le fichier','Condividi file','Udostępnij plik','Bestand delen','Dosyayı paylaş'],
['Auf Platte legen','Put on plate','Poner en la placa','Mettre sur le plateau','Metti sul piatto','Połóż na płycie','Op plaat leggen','Tablaya koy'],
['Schicht-Vorschau ansehen','View layer preview','Ver vista previa de capas','Voir l’aperçu des couches','Vedi anteprima strati','Zobacz podgląd warstw','Laagvoorbeeld bekijken','Katman önizlemesini gör'],
['G-Code teilen / speichern','Share / save G-code','Compartir / guardar G-code','Partager / enregistrer le G-code','Condividi / salva G-code','Udostępnij / zapisz G-code','G-code delen / opslaan','G-code paylaş / kaydet'],
['Zu Favoriten hinzufügen','Add to favorites','Añadir a favoritos','Ajouter aux favoris','Aggiungi ai preferiti','Dodaj do ulubionych','Aan favorieten toevoegen','Favorilere ekle'],
['Aus Favoriten entfernen','Remove from favorites','Quitar de favoritos','Retirer des favoris','Rimuovi dai preferiti','Usuń z ulubionych','Uit favorieten verwijderen','Favorilerden kaldır'],
['Als Favorit merken','Mark as favorite','Marcar como favorito','Marquer comme favori','Segna come preferito','Oznacz jako ulubione','Als favoriet markeren','Favori olarak işaretle'],
['Vom Preset abweichend','Differs from preset','Difiere del preajuste','Diffère du préréglage','Diverso dal preset','Różni się od presetu','Wijkt af van preset','Ön ayardan farklı'],
['Profilwert','Profile value','Valor del perfil','Valeur du profil','Valore profilo','Wartość profilu','Profielwaarde','Profil değeri'],
['aus','off','desactivado','désactivé','spento','wył.','uit','kapalı'],
['Design auswählen','Choose design','Elegir diseño','Choisir le design','Scegli design','Wybierz motyw','Ontwerp kiezen','Tasarım seç'],
['Aktualisieren','Refresh','Actualizar','Actualiser','Aggiorna','Odśwież','Vernieuwen','Yenile'],
['Bearbeiten','Edit','Editar','Modifier','Modifica','Edytuj','Bewerken','Düzenle'],
['Umbenennen','Rename','Renombrar','Renommer','Rinomina','Zmień nazwę','Hernoemen','Yeniden adlandır'],
['Verschieben','Move','Mover','Déplacer','Sposta','Przenieś','Verplaatsen','Taşı'],
['Kopieren','Copy','Copiar','Copier','Copia','Kopiuj','Kopiëren','Kopyala'],
['Merken','Remember','Recordar','Mémoriser','Ricorda','Zapamiętaj','Onthouden','Hatırla'],
['Vergrößern','Zoom in','Acercar','Zoomer','Ingrandisci','Powiększ','Inzoomen','Yakınlaştır'],
['Verkleinern','Zoom out','Alejar','Dézoomer','Riduci','Pomniejsz','Uitzoomen','Uzaklaştır'],
['Einpassen','Fit','Ajustar','Adapter','Adatta','Dopasuj','Passend maken','Sığdır'],
['Zentrieren','Center','Centrar','Centrer','Centra','Wyśrodkuj','Centreren','Ortala'],
['Automatisch anordnen','Arrange automatically','Ordenar automáticamente','Disposer automatiquement','Disponi automaticamente','Rozmieść automatycznie','Automatisch rangschikken','Otomatik düzenle'],
['Maße ändern','Change dimensions','Cambiar medidas','Modifier les dimensions','Cambia misure','Zmień wymiary','Afmetingen wijzigen','Ölçüleri değiştir'],
['Ordner anlegen','Create folder','Crear carpeta','Créer un dossier','Crea cartella','Utwórz folder','Map aanmaken','Klasör oluştur'],
['Ordner löschen','Delete folder','Eliminar carpeta','Supprimer le dossier','Elimina cartella','Usuń folder','Map verwijderen','Klasörü sil'],
['Datei löschen','Delete file','Eliminar archivo','Supprimer le fichier','Elimina file','Usuń plik','Bestand verwijderen','Dosyayı sil'],
['Eintrag löschen','Delete entry','Eliminar entrada','Supprimer l’entrée','Elimina voce','Usuń wpis','Item verwijderen','Kaydı sil'],
['Filament abziehen','Deduct filament','Descontar filamento','Déduire le filament','Detrai filamento','Odejmij filament','Filament aftrekken','Filament düş'],
['Spule speichern','Save spool','Guardar bobina','Enregistrer la bobine','Salva bobina','Zapisz szpulę','Spoel opslaan','Makarayı kaydet'],
['Tags & Notiz speichern','Save tags & note','Guardar etiquetas y nota','Enregistrer étiquettes et note','Salva tag e nota','Zapisz tagi i notatkę','Tags & notitie opslaan','Etiket ve notu kaydet'],
['Upload abbrechen','Cancel upload','Cancelar subida','Annuler l’envoi','Annulla caricamento','Anuluj wysyłanie','Upload annuleren','Yüklemeyi iptal et'],
['Nur Verbindung testen','Test connection only','Solo probar conexión','Tester seulement la connexion','Prova solo la connessione','Tylko przetestuj połączenie','Alleen verbinding testen','Yalnızca bağlantıyı test et'],
['Verbindung','Connection','Conexión','Connexion','Connessione','Połączenie','Verbinding','Bağlantı'],
['Verbindungstest','Connection test','Prueba de conexión','Test de connexion','Test di connessione','Test połączenia','Verbindingstest','Bağlantı testi'],
['Kamera','Camera','Cámara','Caméra','Fotocamera','Kamera','Camera','Kamera'],
['Verhalten','Behavior','Comportamiento','Comportement','Comportamento','Zachowanie','Gedrag','Davranış'],
['Voreinstellungen','Presets','Preajustes','Préréglages','Preset','Presety','Presets','Ön ayarlar'],
['Maße (mm)','Dimensions (mm)','Medidas (mm)','Dimensions (mm)','Misure (mm)','Wymiary (mm)','Afmetingen (mm)','Ölçüler (mm)'],
['Speichern & Drucken','Save & print','Guardar e imprimir','Enregistrer et imprimer','Salva e stampa','Zapisz i drukuj','Opslaan & printen','Kaydet ve yazdır'],
['Tags & Notizen','Tags & notes','Etiquetas y notas','Étiquettes et notes','Tag e note','Tagi i notatki','Tags & notities','Etiketler ve notlar'],
['Datei verwalten','Manage file','Gestionar archivo','Gérer le fichier','Gestisci file','Zarządzaj plikiem','Bestand beheren','Dosyayı yönet'],
['Ordner verwalten','Manage folder','Gestionar carpeta','Gérer le dossier','Gestisci cartella','Zarządzaj folderem','Map beheren','Klasörü yönet'],
['Grenzen (ehrlich)','Limits (honest)','Límites (honestos)','Limites (honnêtes)','Limiti (onesti)','Ograniczenia (uczciwie)','Grenzen (eerlijk)','Sınırlar (dürüstçe)'],
['PIN-Schutz','PIN protection','Protección con PIN','Protection par PIN','Protezione PIN','Ochrona PIN','PIN-beveiliging','PIN koruması'],
['Reihenfolge der Druckwege','Order of print routes','Orden de rutas de impresión','Ordre des voies d’impression','Ordine delle vie di stampa','Kolejność dróg drukowania','Volgorde van printroutes','Baskı yollarının sırası'],
['Alles bleibt lokal auf diesem Handy','Everything stays local on this phone','Todo queda local en este teléfono','Tout reste local sur ce téléphone','Tutto resta locale su questo telefono','Wszystko zostaje lokalnie na tym telefonie','Alles blijft lokaal op deze telefoon','Her şey bu telefonda yerel kalır'],
['Darstellung','Appearance','Apariencia','Apparence','Aspetto','Wygląd','Weergave','Görünüm'],
['Vorschaubilder in der Bibliothek anzeigen','Show thumbnails in the library','Mostrar miniaturas en la biblioteca','Afficher les vignettes dans la bibliothèque','Mostra anteprime nella libreria','Pokaż miniaturki w bibliotece','Miniaturen in bibliotheek tonen','Kütüphanede küçük resimleri göster'],
['Standard-Ansicht in der Bibliothek','Default view in the library','Vista predeterminada en la biblioteca','Vue par défaut dans la bibliothèque','Vista predefinita nella libreria','Domyślny widok biblioteki','Standaardweergave in bibliotheek','Kütüphanede varsayılan görünüm'],
['Liste (Karten untereinander)','List (cards below each other)','Lista (tarjetas una bajo otra)','Liste (cartes les unes sous les autres)','Elenco (schede una sotto l’altra)','Lista (karty jedna pod drugą)','Lijst (kaarten onder elkaar)','Liste (kartlar alt alta)'],
['Raster (Karten nebeneinander)','Grid (cards side by side)','Cuadrícula (tarjetas una junto a otra)','Grille (cartes côte à côte)','Griglia (schede affiancate)','Siatka (karty obok siebie)','Raster (kaarten naast elkaar)','Izgara (kartlar yan yana)'],
['Standard-Drucker','Default printer','Impresora predeterminada','Imprimante par défaut','Stampante predefinita','Domyślna drukarka','Standaardprinter','Varsayılan yazıcı'],
['Standard-Filament','Default filament','Filamento predeterminado','Filament par défaut','Filamento predefinito','Domyślny filament','Standaardfilament','Varsayılan filament'],
['Standard-Schichthöhe','Default layer height','Altura de capa predeterminada','Hauteur de couche par défaut','Altezza strato predefinita','Domyślna wysokość warstwy','Standaardlaagdikte','Varsayılan katman yüksekliği'],
['ACE-Standard-Slot','Default ACE slot','Ranura ACE predeterminada','Emplacement ACE par défaut','Slot ACE predefinito','Domyślny slot ACE','Standaard ACE-slot','Varsayılan ACE yuvası'],
['Extern / Spule','External / spool','Externo / bobina','Externe / bobine','Esterno / bobina','Zewnętrzny / szpula','Extern / spoel','Harici / makara'],
['Wände','Walls','Paredes','Parois','Pareti','Ścianki','Wanden','Duvarlar'],
['Brim standardmäßig an (aus = kein Brim)','Brim on by default (off = no brim)','Brim activado por defecto (desactivado = sin brim)','Brim activé par défaut (désactivé = pas de brim)','Brim attivo di default (spento = niente brim)','Brim domyślnie wł. (wył. = brak brimu)','Brim standaard aan (uit = geen brim)','Brim varsayılan açık (kapalı = brim yok)'],
['Engine-Warnungen im Slice-Ergebnis anzeigen','Show engine warnings in slice result','Mostrar avisos del motor en el resultado','Afficher les avertissements du moteur dans le résultat','Mostra avvisi del motore nel risultato','Pokaż ostrzeżenia silnika w wyniku','Engine-waarschuwingen in sliceresultaat tonen','Dilimleme sonucunda motor uyarılarını göster'],
['Daten','Data','Datos','Données','Dati','Dane','Gegevens','Veriler'],
['Speicher (Schätzung)','Storage (estimate)','Almacenamiento (estimación)','Stockage (estimation)','Archiviazione (stima)','Pamięć (szacunek)','Opslag (schatting)','Depolama (tahmin)'],
['Design','Design','Diseño','Design','Design','Motyw','Ontwerp','Tasarım'],
['Original','Original','Original','Original','Originale','Oryginalny','Origineel','Orijinal'],
['Hell','Light','Claro','Clair','Chiaro','Jasny','Licht','Açık'],
['Dunkel','Dark','Oscuro','Sombre','Scuro','Ciemny','Donker','Koyu'],
['Verlauf löschen …','Delete history …','Eliminar historial …','Supprimer l’historique …','Elimina cronologia …','Usuń historię …','Geschiedenis verwijderen …','Geçmişi sil …'],
['Sicherung exportieren / importieren …','Export / import backup …','Exportar / importar copia …','Exporter / importer la sauvegarde …','Esporta / importa backup …','Eksportuj / importuj kopię …','Back-up exporteren / importeren …','Yedeği dışa / içe aktar …'],
['Alles wirkt sofort und bleibt auf diesem Handy gespeichert.','Everything takes effect immediately and stays saved on this phone.','Todo surte efecto al instante y queda guardado en este teléfono.','Tout prend effet immédiatement et reste enregistré sur ce téléphone.','Tutto ha effetto subito e resta salvato su questo telefono.','Wszystko działa od razu i zostaje zapisane na tym telefonie.','Alles werkt direct en blijft op deze telefoon opgeslagen.','Her şey anında geçerli olur ve bu telefonda kayıtlı kalır.'],
['Darstellung, Drucker, Slicer, Home Assistant, Meldungen, Daten','Appearance, printer, slicer, Home Assistant, notifications, data','Apariencia, impresora, laminador, Home Assistant, avisos, datos','Apparence, imprimante, slicer, Home Assistant, notifications, données','Aspetto, stampante, slicer, Home Assistant, notifiche, dati','Wygląd, drukarka, slicer, Home Assistant, powiadomienia, dane','Weergave, printer, slicer, Home Assistant, meldingen, gegevens','Görünüm, yazıcı, dilimleyici, Home Assistant, bildirimler, veriler'],
['Druckplatte, Filament, Druck-Verlauf, Home Assistant, Sicherung und Einstellungen.','Build plate, filament, print history, Home Assistant, backup and settings.','Placa, filamento, historial, Home Assistant, copia y ajustes.','Plateau, filament, historique, Home Assistant, sauvegarde et réglages.','Piatto, filament, cronologia, Home Assistant, backup e impostazioni.','Płyta, filament, historia, Home Assistant, kopia i ustawienia.','Bouwplaat, filament, geschiedenis, Home Assistant, back-up en instellingen.','Tabla, filament, geçmiş, Home Assistant, yedek ve ayarlar.'],
['Schnell','Quick','Rápido','Rapide','Rapido','Szybkie','Snel','Hızlı'],
['Qualität','Quality','Calidad','Qualité','Qualità','Jakość','Kwaliteit','Kalite'],
['Wände & Oberflächen','Walls & surfaces','Paredes y superficies','Parois et surfaces','Pareti e superfici','Ścianki i powierzchnie','Wanden & oppervlakken','Duvarlar ve yüzeyler'],
['Haftung (Brim / Skirt / Raft)','Adhesion (brim / skirt / raft)','Adherencia (brim / skirt / raft)','Adhérence (brim / skirt / raft)','Adesione (brim / skirt / raft)','Przyczepność (brim / skirt / raft)','Hechting (brim / skirt / raft)','Yapışma (brim / skirt / raft)'],
['Geschwindigkeiten & Beschleunigung','Speeds & acceleration','Velocidades y aceleración','Vitesses et accélération','Velocità e accelerazione','Prędkości i przyspieszenie','Snelheden & versnelling','Hızlar ve ivme'],
['Kühlung & Filament','Cooling & filament','Refrigeración y filamento','Refroidissement et filament','Raffreddamento e filamento','Chłodzenie i filament','Koeling & filament','Soğutma ve filament'],
['Sonstiges','Other','Otros','Divers','Altro','Inne','Overig','Diğer'],
['Schichthöhe','Layer height','Altura de capa','Hauteur de couche','Altezza strato','Wysokość warstwy','Laagdikte','Katman yüksekliği'],
['Stützen erzeugen','Generate supports','Generar soportes','Générer les supports','Genera supporti','Generuj podpory','Steunen genereren','Destek oluştur'],
['Stützen-Typ','Support type','Tipo de soporte','Type de support','Tipo di supporto','Typ podpór','Steuntype','Destek türü'],
['Baum (auto)','Tree (auto)','Árbol (auto)','Arbre (auto)','Albero (auto)','Drzewo (auto)','Boom (auto)','Ağaç (otomatik)'],
['Baum (manuell)','Tree (manual)','Árbol (manual)','Arbre (manuel)','Albero (manuale)','Drzewo (ręcznie)','Boom (handmatig)','Ağaç (manuel)'],
['Normal (auto)','Normal (auto)','Normal (auto)','Normal (auto)','Normale (auto)','Normalne (auto)','Normaal (auto)','Normal (otomatik)'],
['Normal (manuell)','Normal (manual)','Normal (manual)','Normal (manuel)','Normale (manuale)','Normalne (ręcznie)','Normaal (handmatig)','Normal (manuel)'],
['Kein Brim','No brim','Sin brim','Pas de brim','Niente brim','Brak brimu','Geen brim','Brim yok'],
['Nur außen','Outer only','Solo exterior','Extérieur seulement','Solo esterno','Tylko zewnętrzny','Alleen buiten','Yalnızca dış'],
['Nur innen','Inner only','Solo interior','Intérieur seulement','Solo interno','Tylko wewnętrzny','Alleen binnen','Yalnızca iç'],
['Außen + innen','Outer + inner','Exterior + interior','Extérieur + intérieur','Esterno + interno','Zewnętrzny + wewnętrzny','Buiten + binnen','Dış + iç'],
['Düse','Nozzle','Boquilla','Buse','Ugello','Dysza','Spuitmond','Nozul'],
['Bett','Bed','Cama','Plateau','Piatto','Stół','Bed','Tabla'],
['Auf Preset zurücksetzen','Reset to preset','Restablecer al preajuste','Réinitialiser au préréglage','Reimposta al preset','Resetuj do presetu','Resetten naar preset','Ön ayara sıfırla'],
['Profil / G-Code auswählen','Choose profile / G-code','Elegir perfil / G-code','Choisir profil / G-code','Scegli profilo / G-code','Wybierz profil / G-code','Profiel / G-code kiezen','Profil / G-code seç'],
['Mein Profil (Import)','My profile (import)','Mi perfil (importación)','Mon profil (import)','Il mio profilo (import)','Mój profil (import)','Mijn profiel (import)','Profilim (içe aktar)'],
['Box mit Deckel','Box with lid','Caja con tapa','Boîte avec couvercle','Scatola con coperchio','Pudełko z pokrywką','Doos met deksel','Kapaklı kutu'],
['L-Winkel / Halterung','L-bracket / mount','Escuadra en L / soporte','Équerre en L / support','Staffa a L / supporto','Kątownik L / uchwyt','L-hoek / houder','L köşebent / tutucu'],
['Wandhaken','Wall hook','Gancho de pared','Crochet mural','Gancio da parete','Haczyk ścienny','Wandhaak','Duvar kancası'],
['Knopf / Drehgriff','Knob / rotary grip','Perilla / mando giratorio','Bouton / poignée rotative','Manopola / impugnatura','Pokrętło / uchwyt obrotowy','Knop / draaigreep','Düğme / döner tutamak'],
['Abstandshalter','Spacer','Espaciador','Entretoise','Distanziale','Element dystansowy','Afstandhouder','Ara parça'],
['Kabelclip','Cable clip','Clip de cable','Pince-câble','Clip per cavo','Klips kablowy','Kabelclip','Kablo klipsi'],
['Platte mit Löchern','Plate with holes','Placa con agujeros','Plaque avec trous','Piastra con fori','Płytka z otworami','Plaat met gaten','Delikli plaka'],
['Rohrschelle','Pipe clamp','Abrazadera de tubo','Collier de tube','Fascetta per tubo','Obejma rurowa','Buisklem','Boru kelepçesi'],
['Vorlagen','Templates','Plantillas','Modèles','Modelli','Szablony','Sjablonen','Şablonlar'],
['Zuletzt benutzt','Recently used','Usados recientemente','Récemment utilisés','Usati di recente','Ostatnio używane','Recent gebruikt','Son kullanılanlar'],
['Länge','Length','Longitud','Longueur','Lunghezza','Długość','Lengte','Uzunluk'],
['Breite','Width','Anchura','Largeur','Larghezza','Szerokość','Breedte','Genişlik'],
['Höhe','Height','Altura','Hauteur','Altezza','Wysokość','Hoogte','Yükseklik'],
['Dicke','Thickness','Grosor','Épaisseur','Spessore','Grubość','Dikte','Kalınlık'],
['Wandstärke','Wall thickness','Grosor de pared','Épaisseur de paroi','Spessore parete','Grubość ścianki','Wanddikte','Duvar kalınlığı'],
['Durchmesser','Diameter','Diámetro','Diamètre','Diametro','Średnica','Diameter','Çap'],
['Eckenradius','Corner radius','Radio de esquina','Rayon des coins','Raggio angoli','Promień narożnika','Hoekradius','Köşe yarıçapı'],
['Schraubloch Ø','Screw hole Ø','Agujero de tornillo Ø','Trou de vis Ø','Foro vite Ø','Otwór na śrubę Ø','Schroefgat Ø','Vida deliği Ø'],
['Schraublöcher','Screw holes','Agujeros de tornillo','Trous de vis','Fori vite','Otwory na śruby','Schroefgaten','Vida delikleri'],
['Erste Schritte','Getting started','Primeros pasos','Premiers pas','Primi passi','Pierwsze kroki','Aan de slag','İlk adımlar'],
['Slicer','Slicer','Laminador','Slicer','Slicer','Slicer','Slicer','Dilimleyici'],
['Druckplatte und ACE/AMS-Farben','Build plate and ACE/AMS colors','Placa y colores ACE/AMS','Plateau et couleurs ACE/AMS','Piatto e colori ACE/AMS','Płyta i kolory ACE/AMS','Bouwplaat en ACE/AMS-kleuren','Tabla ve ACE/AMS renkleri'],
['Home Assistant einrichten','Set up Home Assistant','Configurar Home Assistant','Configurer Home Assistant','Configura Home Assistant','Skonfiguruj Home Assistant','Home Assistant instellen','Home Assistant kur'],
['Anycubic Cloud-Weg und LAN-Weg','Anycubic cloud route and LAN route','Ruta cloud de Anycubic y ruta LAN','Voie cloud Anycubic et voie LAN','Via cloud Anycubic e via LAN','Droga chmury Anycubic i LAN','Anycubic cloudroute en LAN-route','Anycubic bulut yolu ve LAN yolu'],
['Lokaler Server','Local server','Servidor local','Serveur local','Server locale','Serwer lokalny','Lokale server','Yerel sunucu'],
['Filament, Verlauf und Benachrichtigungen','Filament, history and notifications','Filamento, historial y avisos','Filament, historique et notifications','Filamento, cronologia e notifiche','Filament, historia i powiadomienia','Filament, geschiedenis en meldingen','Filament, geçmiş ve bildirimler'],
['Sicherung exportieren/importieren','Export/import backup','Exportar/importar copia','Exporter/importer la sauvegarde','Esporta/importa backup','Eksportuj/importuj kopię','Back-up exporteren/importeren','Yedeği dışa/içe aktar'],
['Einstellungen erklärt','Settings explained','Ajustes explicados','Réglages expliqués','Impostazioni spiegate','Ustawienia wyjaśnione','Instellingen uitgelegd','Ayarlar açıklandı'],
['Fehlerbehebung','Troubleshooting','Solución de problemas','Dépannage','Risoluzione problemi','Rozwiązywanie problemów','Problemen oplossen','Sorun giderme'],
['Inhaltsverzeichnis','Contents','Índice','Sommaire','Indice','Spis treści','Inhoudsopgave','İçindekiler'],
['Treffer','Matches','Resultados','Résultats','Risultati','Wyniki','Resultaten','Sonuçlar'],
['Datei wirklich löschen?','Really delete file?','¿Eliminar el archivo?','Supprimer vraiment le fichier ?','Eliminare davvero il file?','Naprawdę usunąć plik?','Bestand echt verwijderen?','Dosya gerçekten silinsin mi?'],
['Ordner löschen?','Delete folder?','¿Eliminar carpeta?','Supprimer le dossier ?','Eliminare la cartella?','Usunąć folder?','Map verwijderen?','Klasör silinsin mi?'],
['Eintrag löschen?','Delete entry?','¿Eliminar entrada?','Supprimer l’entrée ?','Eliminare la voce?','Usunąć wpis?','Item verwijderen?','Kayıt silinsin mi?'],
['Spule löschen?','Delete spool?','¿Eliminar bobina?','Supprimer la bobine ?','Eliminare la bobina?','Usunąć szpulę?','Spoel verwijderen?','Makara silinsin mi?'],
['Verlauf löschen?','Delete history?','¿Eliminar historial?','Supprimer l’historique ?','Eliminare la cronologia?','Usunąć historię?','Geschiedenis verwijderen?','Geçmiş silinsin mi?'],
['Gesamten Verlauf löschen?','Delete entire history?','¿Eliminar todo el historial?','Supprimer tout l’historique ?','Eliminare tutta la cronologia?','Usunąć całą historię?','Hele geschiedenis verwijderen?','Tüm geçmiş silinsin mi?'],
['Druck starten?','Start print?','¿Iniciar impresión?','Démarrer l’impression ?','Avviare la stampa?','Rozpocząć drukowanie?','Print starten?','Baskı başlatılsın mı?'],
['Druck pausieren?','Pause print?','¿Pausar impresión?','Mettre l’impression en pause ?','Mettere in pausa la stampa?','Wstrzymać drukowanie?','Print pauzeren?','Baskı duraklatılsın mı?'],
['Druck fortsetzen?','Resume print?','¿Continuar impresión?','Reprendre l’impression ?','Riprendere la stampa?','Wznowić drukowanie?','Print hervatten?','Baskıya devam edilsin mi?'],
['Druck wirklich abbrechen?','Really cancel print?','¿Cancelar la impresión?','Annuler vraiment l’impression ?','Annullare davvero la stampa?','Naprawdę anulować drukowanie?','Print echt annuleren?','Baskı gerçekten iptal edilsin mi?'],
['Ja, abbrechen','Yes, cancel','Sí, cancelar','Oui, annuler','Sì, annulla','Tak, anuluj','Ja, annuleren','Evet, iptal et'],
['Ja, pausieren','Yes, pause','Sí, pausar','Oui, pause','Sì, pausa','Tak, wstrzymaj','Ja, pauzeren','Evet, duraklat'],
['Ja, fortsetzen','Yes, resume','Sí, continuar','Oui, reprendre','Sì, riprendi','Tak, wznów','Ja, hervatten','Evet, devam et'],
['An Drucker senden','Send to printer','Enviar a la impresora','Envoyer à l’imprimante','Invia alla stampante','Wyślij do drukarki','Naar printer sturen','Yazıcıya gönder'],
['An Drucker senden?','Send to printer?','¿Enviar a la impresora?','Envoyer à l’imprimante ?','Inviare alla stampante?','Wysłać do drukarki?','Naar printer sturen?','Yazıcıya gönderilsin mi?'],
['Verbindung trennen?','Disconnect?','¿Desconectar?','Se déconnecter ?','Disconnettere?','Rozłączyć?','Verbinding verbreken?','Bağlantı kesilsin mi?'],
['Platte leeren?','Clear plate?','¿Vaciar la placa?','Vider le plateau ?','Svuotare il piatto?','Wyczyścić płytę?','Plaat leegmaken?','Tabla temizlensin mi?'],
['Objekte überlappen?','Objects overlapping?','¿Objetos solapados?','Objets superposés ?','Oggetti sovrapposti?','Obiekty się nakładają?','Objecten overlappen?','Nesneler çakışıyor mu?'],
['Filament abziehen?','Deduct filament?','¿Descontar filamento?','Déduire le filament ?','Detrarre il filamento?','Odjąć filament?','Filament aftrekken?','Filament düşülsün mü?'],
['Erneut slicen?','Slice again?','¿Laminar de nuevo?','Découper à nouveau ?','Affettare di nuovo?','Tnij ponownie?','Opnieuw slicen?','Tekrar dilimlensin mi?'],
['Sicherung wiederherstellen?','Restore backup?','¿Restaurar copia?','Restaurer la sauvegarde ?','Ripristinare il backup?','Przywrócić kopię?','Back-up herstellen?','Yedek geri yüklensin mi?'],
['Lokalen Server einschalten?','Turn on local server?','¿Activar servidor local?','Activer le serveur local ?','Accendere il server locale?','Włączyć serwer lokalny?','Lokale server inschakelen?','Yerel sunucu açılsın mı?'],
['PIN-Schutz ausstellen?','Turn off PIN protection?','¿Desactivar protección PIN?','Désactiver la protection PIN ?','Disattivare la protezione PIN?','Wyłączyć ochronę PIN?','PIN-beveiliging uitschakelen?','PIN koruması kapatılsın mı?'],
['ACE-Slots übernehmen?','Apply ACE slots?','¿Aplicar ranuras ACE?','Appliquer les emplacements ACE ?','Applicare gli slot ACE?','Zastosować sloty ACE?','ACE-slots overnemen?','ACE yuvaları uygulansın mı?'],
['ACE übernehmen','Apply ACE','Aplicar ACE','Appliquer ACE','Applica ACE','Zastosuj ACE','ACE overnemen','ACE uygula'],
['ACE übernommen','ACE applied','ACE aplicado','ACE appliqué','ACE applicato','ACE zastosowano','ACE overgenomen','ACE uygulandı'],
['Lokaler Server (nur Heimnetz)','Local server (home network only)','Servidor local (solo red doméstica)','Serveur local (réseau domestique uniquement)','Server locale (solo rete domestica)','Serwer lokalny (tylko sieć domowa)','Lokale server (alleen thuisnetwerk)','Yerel sunucu (yalnızca ev ağı)'],
['🌐 Lokaler Server (nur Heimnetz)','🌐 Local server (home network only)','🌐 Servidor local (solo red doméstica)','🌐 Serveur local (réseau domestique uniquement)','🌐 Server locale (solo rete domestica)','🌐 Serwer lokalny (tylko sieć domowa)','🌐 Lokale server (alleen thuisnetwerk)','🌐 Yerel sunucu (yalnızca ev ağı)'],
['An (wartet)','On (waiting)','Activado (esperando)','Activé (en attente)','Attivo (in attesa)','Wł. (oczekiwanie)','Aan (wachtend)','Açık (bekliyor)'],
['Importiert','Imported','Importados','Importés','Importati','Zaimportowane','Geïmporteerd','İçe aktarılanlar'],
['Externe Spule','External spool','Bobina externa','Bobine externe','Bobina esterna','Szpula zewnętrzna','Externe spoel','Harici makara'],
['Schicht auswählen','Select layer','Seleccionar capa','Choisir la couche','Seleziona strato','Wybierz warstwę','Laag kiezen','Katman seç'],
['Schicht weiter','Next layer','Capa siguiente','Couche suivante','Strato successivo','Następna warstwa','Volgende laag','Sonraki katman'],
['Schicht zurück','Previous layer','Capa anterior','Couche précédente','Strato precedente','Poprzednia warstwa','Vorige laag','Önceki katman'],
['3D-Vorschau, mit Finger drehen','3D preview, drag to rotate','Vista 3D, girar con el dedo','Aperçu 3D, faire pivoter au doigt','Anteprima 3D, ruota con il dito','Podgląd 3D, obracaj palcem','3D-voorbeeld, draaien met vinger','3D önizleme, parmakla döndür'],
['Im Handbuch suchen','Search the manual','Buscar en el manual','Rechercher dans le manuel','Cerca nel manuale','Szukaj w instrukcji','Zoeken in handleiding','Kılavuzda ara'],
['Drehung in Grad','Rotation in degrees','Rotación en grados','Rotation en degrés','Rotazione in gradi','Obrót w stopniach','Rotatie in graden','Derece cinsinden döndürme'],
['Skalierung in Prozent','Scale in percent','Escala en porcentaje','Échelle en pour cent','Scala in percentuale','Skala w procentach','Schaal in procent','Yüzde ölçek'],
['Verbindungsmodus','Connection mode','Modo de conexión','Mode de connexion','Modalità di connessione','Tryb połączenia','Verbindingsmodus','Bağlantı modu'],
['ACE-Belegung','ACE assignment','Asignación ACE','Affectation ACE','Assegnazione ACE','Przypisanie ACE','ACE-bezetting','ACE ataması'],
['Auch über Hotspot/mobile Daten erlauben (unterwegs ohne WLAN; Standard: aus)','Also allow via hotspot/mobile data (on the go without Wi-Fi; default: off)','Permitir también por hotspot/datos móviles (fuera sin Wi-Fi; por defecto: no)','Autoriser aussi via hotspot/données mobiles (en déplacement sans Wi-Fi ; par défaut : non)','Consenti anche via hotspot/dati mobili (fuori senza Wi-Fi; predefinito: no)','Zezwalaj też przez hotspot/dane mobilne (w drodze bez Wi-Fi; domyślnie: nie)','Ook toestaan via hotspot/mobiele data (onderweg zonder wifi; standaard: uit)','Hotspot/mobil veri üzerinden de izin ver (Wi-Fi olmadan yolda; varsayılan: kapalı)'],
['Server läuft in','Server runs on','El servidor funciona en','Le serveur fonctionne sur','Il server funziona su','Serwer działa w','Server draait op','Sunucu şurada çalışır'],
['Nur WLAN (Heimnetz)','Wi-Fi only (home network)','Solo Wi-Fi (red doméstica)','Wi-Fi uniquement (réseau domestique)','Solo Wi-Fi (rete domestica)','Tylko Wi-Fi (sieć domowa)','Alleen wifi (thuisnetwerk)','Yalnızca Wi-Fi (ev ağı)'],
['Nur Hotspot','Hotspot only','Solo hotspot','Hotspot uniquement','Solo hotspot','Tylko hotspot','Alleen hotspot','Yalnızca hotspot'],
['WLAN und Hotspot','Wi-Fi and hotspot','Wi-Fi y hotspot','Wi-Fi et hotspot','Wi-Fi e hotspot','Wi-Fi i hotspot','Wifi en hotspot','Wi-Fi ve hotspot'],
['Hotspot-Warnung','Hotspot warning','Aviso de hotspot','Avertissement hotspot','Avviso hotspot','Ostrzeżenie hotspot','Hotspotwaarschuwing','Hotspot uyarısı'],
['Unterwegs ohne WLAN: Hotspot/mobile Daten','On the go without Wi-Fi: hotspot/mobile data','Fuera sin Wi-Fi: hotspot/datos móviles','En déplacement sans Wi-Fi : hotspot/données mobiles','Fuori senza Wi-Fi: hotspot/dati mobili','W drodze bez Wi-Fi: hotspot/dane mobilne','Onderweg zonder wifi: hotspot/mobiele data','Wi-Fi olmadan yolda: hotspot/mobil veri'],
['Unterwegs: Fern-Adresse oder WireGuard','On the go: remote address or WireGuard','Fuera: dirección remota o WireGuard','En déplacement : adresse distante ou WireGuard','Fuori: indirizzo remoto o WireGuard','W drodze: adres zdalny lub WireGuard','Onderweg: adres op afstand of WireGuard','Yolda: uzak adres veya WireGuard'],
['Netz','Network','Red','Réseau','Rete','Sieć','Netwerk','Ağ'],
['WLAN (Heimnetz)','Wi-Fi (home network)','Wi-Fi (red doméstica)','Wi-Fi (réseau domestique)','Wi-Fi (rete domestica)','Wi-Fi (sieć domowa)','Wifi (thuisnetwerk)','Wi-Fi (ev ağı)'],
['Kabelnetz','Wired network','Red por cable','Réseau filaire','Rete cablata','Sieć przewodowa','Bedraad netwerk','Kablolu ağ'],
['Ersteinrichtung','First-time setup','Configuración inicial','Configuration initiale','Configurazione iniziale','Pierwsza konfiguracja','Eerste instelling','İlk kurulum'],
['Ersteinrichtung erneut starten','Restart first-time setup','Reiniciar configuración inicial','Relancer la configuration initiale','Riavvia configurazione iniziale','Uruchom ponownie pierwszą konfigurację','Eerste instelling opnieuw starten','İlk kurulumu yeniden başlat'],
['Willkommen bei DruckWerk','Welcome to DruckWerk','Bienvenido a DruckWerk','Bienvenue dans DruckWerk','Benvenuto in DruckWerk','Witamy w DruckWerk','Welkom bij DruckWerk','DruckWerk’e hoş geldiniz'],
['Sprache & Design','Language & design','Idioma y diseño','Langue et design','Lingua e design','Język i motyw','Taal & ontwerp','Dil ve tasarım'],
['Welchen Drucker hast du?','Which printer do you have?','¿Qué impresora tienes?','Quelle imprimante as-tu ?','Che stampante hai?','Jaką masz drukarkę?','Welke printer heb je?','Hangi yazıcın var?'],
['Wie druckst du?','How do you print?','¿Cómo imprimes?','Comment imprimes-tu ?','Come stampi?','Jak drukujesz?','Hoe print je?','Nasıl baskı yapıyorsun?'],
['Einrichtung','Setup','Configuración','Configuration','Configurazione','Konfiguracja','Instelling','Kurulum'],
['Überspringen','Skip','Omitir','Passer','Salta','Pomiń','Overslaan','Atla'],
['Server öffnen …','Open server …','Abrir servidor …','Ouvrir le serveur …','Apri server …','Otwórz serwer …','Server openen …','Sunucuyu aç …'],
['Server-Reiter öffnen …','Open server tab …','Abrir pestaña del servidor …','Ouvrir l’onglet serveur …','Apri scheda server …','Otwórz zakładkę serwera …','Servertab openen …','Sunucu sekmesini aç …'],
['Server-Reiter ansehen','View server tab','Ver pestaña del servidor','Voir l’onglet serveur','Vedi scheda server','Zobacz zakładkę serwera','Servertab bekijken','Sunucu sekmesine bak'],
['Server einschalten','Turn server on','Activar servidor','Activer le serveur','Accendi server','Włącz serwer','Server inschakelen','Sunucuyu aç'],
['Server stoppen','Stop server','Detener servidor','Arrêter le serveur','Ferma server','Zatrzymaj serwer','Server stoppen','Sunucuyu durdur'],
['Status aktualisieren','Refresh status','Actualizar estado','Actualiser le statut','Aggiorna stato','Odśwież status','Status vernieuwen','Durumu yenile'],
['Erweiterte Einstellungen','Advanced settings','Ajustes avanzados','Réglages avancés','Impostazioni avanzate','Ustawienia zaawansowane','Geavanceerde instellingen','Gelişmiş ayarlar'],
['Andere Marke','Other brand','Otra marca','Autre marque','Altra marca','Inna marka','Ander merk','Diğer marka'],
['Generisch / weiß nicht','Generic / don’t know','Genérica / no sé','Générique / je ne sais pas','Generica / non so','Generyczna / nie wiem','Generiek / weet niet','Genel / bilmiyorum'],
['Modell','Model','Modelo','Modèle','Modello','Model','Model','Model'],
['Fertig – zum Start','Done – to home','Listo – al inicio','Terminé – vers l’accueil','Fatto – alla home','Gotowe – do startu','Klaar – naar start','Bitti – başlangıca'],
['Drucker-Ansicht öffnen','Open printer view','Abrir vista de impresora','Ouvrir la vue imprimante','Apri vista stampante','Otwórz widok drukarki','Printerweergave openen','Yazıcı görünümünü aç'],
['Drucker-Ansicht öffnen …','Open printer view …','Abrir vista de impresora …','Ouvrir la vue imprimante …','Apri vista stampante …','Otwórz widok drukarki …','Printerweergave openen …','Yazıcı görünümünü aç …'],
['Adresse speichern','Save address','Guardar dirección','Enregistrer l’adresse','Salva indirizzo','Zapisz adres','Adres opslaan','Adresi kaydet'],
['Server (optional)','Server (optional)','Servidor (opcional)','Serveur (optionnel)','Server (opzionale)','Serwer (opcjonalnie)','Server (optioneel)','Sunucu (isteğe bağlı)'],
['Nur slicen','Slice only','Solo laminar','Découper seulement','Solo affettare','Tylko tnij','Alleen slicen','Yalnızca dilimle'],
['Status','Status','Estado','Statut','Stato','Status','Status','Durum'],
['Ersteinrichtung (Assistent)','First-time setup (wizard)','Configuración inicial (asistente)','Configuration initiale (assistant)','Configurazione iniziale (procedura guidata)','Pierwsza konfiguracja (kreator)','Eerste instelling (wizard)','İlk kurulum (sihirbaz)'],
['Eigener Reiter „Server“','Own “Server” tab','Pestaña propia «Servidor»','Onglet propre « Serveur »','Scheda propria «Server»','Własna zakładka „Serwer”','Eigen tabblad „Server”','Kendi „Sunucu” sekmesi'],
];

/* EN-Erweiterung: [Deutsch, English]. Andere Sprachen fallen
   hier ehrlich auf Englisch zurück (nie leer). Enthält alle
   Slicer-Feldnamen + Auswahllisten, Generator-Maße/Vorlagen/
   Warnungen, Handbuch-Untertitel + Abschnittstitel und die
   übrigen Überschriften/Knöpfe aus Drucker/HA/Server. */
var I18N_EN = [
/* v2.5.0 Experten-Modus (525 Einstellungen, lang: EN) */
["Standard (115)","Standard (115)"],
["Experte (525)","Expert (525)"],
["525 Einstellungen gesamt: Prozess 300 · Filament 116 · Drucker 109.","525 settings in total: process 300 · filament 116 · printer 109."],
["Prozess (300)","Process (300)"],
["Filament (116)","Filament (116)"],
["Drucker (109)","Printer (109)"],
["Prozess zurücksetzen","Reset process"],
["Filament zurücksetzen","Reset filament"],
["Drucker zurücksetzen","Reset printer"],
["Alle Expertenwerte zurücksetzen","Reset all expert values"],
["Expertenprofil exportieren","Export expert profile"],
["Geändert","Changed"],
["Qualität","Quality"],
["Stärke","Strength"],
["Geschwindigkeit","Speed"],
["Multimaterial","Multi-material"],
["Sonstiges","Other"],
["Filament allgemein","Filament general"],
["Temperaturen","Temperatures"],
["Kühlung","Cooling"],
["Filamentwechsel","Filament change"],
["Bauraum & Düse","Build volume & nozzle"],
["Drucker allgemein","Printer general"],
["Maschinengrenzen","Machine limits"],
["Lüfter","Fans"],
["In allen 525 suchen: Name oder Key, z. B. seam_position","Search all 525: name or key, e.g. seam_position"],
["Keine Einstellung gefunden. Suche geht über Name und Engine-Key, z. B. „Naht“ oder „seam_position“.","No setting found. Search covers name and engine key, e.g. “seam” or “seam_position”."],
["Export ist in dieser Umgebung nicht verfügbar.","Export is not available in this environment."],
["Experten-Druckerwerte","Expert printer values"],
/* v2.4.5 Server-Reiter + Ersteinrichtung (lang: EN) */
["Druckplatte, Filament, Druck-Verlauf, Home Assistant, Server, Sicherung und Einstellungen.","Build plate, filament, print history, Home Assistant, server, backup and settings."],
["Lokaler Server nur für dein Heimnetz oder deinen Hotspot – standardmäßig aus, PIN Pflicht.","Local server for your home network or hotspot only – off by default, PIN required."],
["Server ist an – antippen zum Ausschalten.","Server is on – tap to turn it off."],
["Server ist aus – antippen zum Einschalten.","Server is off – tap to turn it on."],
["Autostart, Akku und Auto-Aus. Alles standardmäßig aus.","Autostart, battery and auto-off. Everything off by default."],
["Der lokale Server hat jetzt einen eigenen Reiter im Seitenmenü – dort schaltest du ihn ein/aus, siehst Adresse und QR-Code und stellst PIN, Upload und Hotspot ein. Standardmäßig aus, PIN Pflicht.","The local server now has its own tab in the side menu – there you turn it on/off, see the address and QR code, and set PIN, upload and hotspot. Off by default, PIN required."],
["Der lokale Server hat einen eigenen Reiter im Seitenmenü – dort schaltest du ihn ein/aus und stellst PIN, Upload und Hotspot ein. Standardmäßig aus, PIN Pflicht.","The local server has its own tab in the side menu – there you turn it on/off and set PIN, upload and hotspot. Off by default, PIN required."],
["Der Assistent führt Schritt für Schritt durch Sprache/Design, Drucker, Druckweg, Einrichtung und Server. Überspringen geht jederzeit, deine bisherigen Daten bleiben.","The wizard guides you step by step through language/design, printer, print route, setup and server. You can skip at any time; your existing data stays."],
["Kurz einrichten – überspringen geht jederzeit.","Quick setup – you can skip at any time."],
["Deine 3D-Druckdateien, Slicer und Drucker-Steuerung in einer App – alles lokal auf diesem Handy, ohne Konto.","Your 3D print files, slicer and printer control in one app – everything local on this phone, no account."],
["Die Ersteinrichtung führt dich kurz durch Sprache und Design, deinen Drucker und die Frage:","The first-time setup briefly guides you through language and design, your printer and the question:"],
["Du kannst jeden Schritt überspringen und alles später in den Einstellungen ändern.","You can skip every step and change everything later in the settings."],
["Bibliothek, Generator und Slicer gehen immer – auch ganz ohne Drucker-Verbindung.","Library, generator and slicer always work – even without any printer connection."],
["Home Assistant ist optional, kein Zwang.","Home Assistant is optional, not required."],
["Zugangsdaten bleiben nur in dieser App.","Credentials stay only in this app."],
["Wirkt sofort und bleibt gespeichert. Später änderbar in den Einstellungen unter „Darstellung“.","Applies immediately and stays saved. Changeable later in settings under “Appearance”."],
["Wird dein Standard-Drucker für Slicer und Druckplatte. Ändern geht jederzeit in den Einstellungen.","Becomes your default printer for slicer and build plate. Changeable any time in the settings."],
["Wähle deinen Weg – gespeichert, jederzeit änderbar, keiner wird erzwungen.","Choose your route – saved, changeable any time, none is forced."],
["Home Assistant ist optional.","Home Assistant is optional."],
["Bitte einen Weg antippen – oder unten überspringen.","Please tap a route – or skip below."],
["Bitte einen Weg antippen – oder unten „Überspringen“.","Please tap a route – or “Skip” below."],
["Du hast noch keinen Druckweg gewählt. Geh einen Schritt zurück und tippe einen Weg an – oder überspringe die Ersteinrichtung und richte alles später in der Drucker-Ansicht ein.","You have not chosen a print route yet. Go back one step and tap a route – or skip the first-time setup and set everything up later in the printer view."],
["✓ Home Assistant ist schon verbunden. Weiter geht es mit dem Server-Schritt.","✓ Home Assistant is already connected. Continue with the server step."],
["Der lokale Server zeigt deine Bibliothek und letzte G-Codes am PC im eigenen WLAN oder über den Handy-Hotspot – herunterladen ohne USB/SD am Handy.","The local server shows your library and latest G-codes on your PC in your own Wi-Fi or via the phone hotspot – download without USB/SD on the phone."],
["Standardmäßig aus","Off by default"],
["– er läuft nur, wenn du ihn im Server-Reiter einschaltest.","– it only runs when you turn it on in the server tab."],
["PIN ist Pflicht","PIN is required"],
[", Upload ist standardmäßig aus (nur lesend).",", upload is off by default (read-only)."],
["Auf schwachen Handys kostet er Akku und Wärme, solange er läuft – nur bei Bedarf an, danach aus.","On weak phones it costs battery and heat while it runs – only on when needed, then off."],
["Über Hotspot/mobile Daten kann er Datenvolumen verbrauchen (Standard: aus).","Via hotspot/mobile data it can use data volume (default: off)."],
["Du kannst das auch später machen: Seitenmenü (☰) → „Server“.","You can also do this later: side menu (☰) → “Server”."],
["Alles gespeichert. Ändern geht jederzeit in den Einstellungen und in der Drucker-Ansicht.","Everything saved. Changeable any time in the settings and in the printer view."],
["aus (eigener Reiter im Seitenmenü)","off (own tab in the side menu)"],
["nicht verbunden","not connected"],
["verbunden","connected"],
["Server bleibt lokal · nichts geht ins Internet","Server stays local · nothing goes to the internet"],
["Direkt im Heimnetz (Anycubic LAN)","Directly on the home network (Anycubic LAN)"],
["Direkt im Heimnetz","Directly on the home network"],
["Hersteller-App / Cloud-Weg","Manufacturer app / cloud route"],
["G-Code auf SD-Karte / USB","G-code on SD card / USB"],
["Im Server-Reiter einschalten (PIN festlegen, falls noch keine da ist).","Turn it on in the server tab (set a PIN if none exists yet)."],
/* Slicer-Felder (alle aus slicer.js) */
['Infill','Infill'],['Infill-Muster','Infill pattern'],
['Infill-Dichte','Infill density'],['Brim','Brim'],
['Erste Schicht: Höhe','First layer: height'],
['Erste Schicht: Linienbreite','First layer: line width'],
['Linienbreite (Standard)','Line width (default)'],
['Linienbreite Außenwand','Outer wall line width'],
['Linienbreite Innenwand','Inner wall line width'],
['Linienbreite Infill','Infill line width'],
['Linienbreite Oberfläche','Surface line width'],
['Linienbreite Stützen','Support line width'],
['Wandgenerator','Wall generator'],['Wandreihenfolge','Wall order'],
['Innen → Außen','Inner → outer'],['Außen → Innen','Outer → inner'],
['Innen → Außen → Innen','Inner → outer → inner'],
['Nahtposition','Seam position'],['Nächste','Nearest'],
['Ausgerichtet','Aligned'],['Hinten','Back'],['Zufällig','Random'],
['Präzise Wand','Precise wall'],
['Lücken füllen (Gap Fill)','Gap fill'],['Überall','Everywhere'],
['Nur oben/unten','Top/bottom only'],['Nirgends','Nowhere'],
['Dünne Wände erkennen','Detect thin walls'],
['Auflösung','Resolution'],['Obere Schichten','Top shell layers'],
['Untere Schichten','Bottom shell layers'],
['Obere Schalendicke (0 = Schichten)','Top shell thickness (0 = layers)'],
['Untere Schalendicke (0 = Schichten)','Bottom shell thickness (0 = layers)'],
['Muster obere Oberfläche','Top surface pattern'],
['Muster untere Oberfläche','Bottom surface pattern'],
['Nur eine Wand oben','One wall on top only'],
['Nur eine Wand in erster Schicht','One wall on first layer only'],
['Ironing (Bügeln)','Ironing'],['Obere Oberflächen','Top surfaces'],
['Nur oberste Schicht','Topmost layer only'],
['Alle Oberflächen','All surfaces'],['Ironing-Flow','Ironing flow'],
['Ironing-Abstand','Ironing spacing'],
['Ironing-Geschwindigkeit','Ironing speed'],
['Ironing-Muster','Ironing pattern'],
['Überlappung Wand/Infill','Wall/infill overlap'],
['Überlappung Oberfläche/Wand','Surface/wall overlap'],
['Infill-Richtung','Infill direction'],
['Infill-Schichten kombinieren','Combine infill layers'],
['Mindestfläche für Infill','Minimum infill area'],
['Muster Voll-Infill innen','Internal solid infill pattern'],
['Stützen-Stil','Support style'],
['Standard (Grid/Organic)','Default (grid/organic)'],
['Baum stark','Tree strong'],['Baum schlank','Tree slim'],
['Baum hybrid','Tree hybrid'],
['Überhang-Schwelle (0 = auto)','Overhang threshold (0 = auto)'],
['Stützen nur auf dem Bett','Supports on bed only'],
['Z-Abstand oben','Top Z distance'],
['Z-Abstand unten','Bottom Z distance'],
['XY-Abstand zum Objekt','XY distance to object'],
['Schnittstelle oben: Schichten','Top interface layers'],
['Schnittstelle unten: Schichten (-1 = auto)','Bottom interface layers (-1 = auto)'],
['Schnittstelle: Muster','Interface pattern'],
['Schnittstelle: Abstand','Interface spacing'],
['Baumstützen: Wände','Tree supports: walls'],
['Baumstützen: Astwinkel','Tree supports: branch angle'],
['Baumstützen: Astabstand','Tree supports: branch distance'],
['Brim-Breite','Brim width'],['Brim-Abstand zum Objekt','Brim-object gap'],
['Skirt-Schleifen','Skirt loops'],['Skirt-Abstand','Skirt distance'],
['Skirt-Höhe (Schichten)','Skirt height (layers)'],
['Raft-Schichten','Raft layers'],['Raft-Erweiterung','Raft expansion'],
['Erste Schicht','First layer'],
['Erste Schicht Infill','First layer infill'],
['Außenwand','Outer wall'],['Innenwand','Inner wall'],
['Voll-Infill innen','Internal solid infill'],
['Obere Oberfläche','Top surface'],
['Stütz-Schnittstelle','Support interface'],['Brücken','Bridges'],
['Lückenfüllung','Gap infill'],['Leerfahrt','Travel'],
['Beschleunigung Standard','Default acceleration'],
['Beschleunigung erste Schicht','First layer acceleration'],
['Beschleunigung Außenwand','Outer wall acceleration'],
['Beschleunigung Innenwand','Inner wall acceleration'],
['Beschleunigung Infill','Infill acceleration'],
['Beschleunigung Oberfläche','Surface acceleration'],
['Beschleunigung Leerfahrt','Travel acceleration'],
['Ruck (Jerk)','Jerk'],['Druckplatte','Build plate'],
['Bett Cool Plate','Cool Plate bed temp'],
['Bett Textured PEI','Textured PEI bed temp'],
['Düse erste Schicht','Nozzle first layer'],
['Bett erste Schicht','Bed first layer'],
['Bauteillüfter min','Part fan min'],['Bauteillüfter max','Part fan max'],
['Lüfter bei Überhängen/Brücken','Overhang/bridge fan'],
['Brückenlüfter aktiv','Bridge fan on'],
['Lüfter aus für erste Schichten','Fan off for first layers'],
['Volle Lüfterdrehzahl ab Schicht (0 = auto)','Full fan from layer (0 = auto)'],
['Mindest-Schichtzeit','Minimum layer time'],
['Mindestgeschwindigkeit beim Verlangsamen','Min. speed when slowing down'],
['Flow-Verhältnis','Flow ratio'],
['Pressure Advance aktiv','Pressure advance on'],
['Max. volumetrische Geschwindigkeit','Max. volumetric speed'],
['Retraction-Länge','Retraction length'],
['Retraction-Geschwindigkeit','Retraction speed'],
['Z-Hop (leer = Druckerprofil)','Z-hop (empty = printer profile)'],
['Filament-Durchmesser','Filament diameter'],
['Filament-Dichte','Filament density'],
['Elefantenfuß-Kompensation','Elephant foot compensation'],
['XY-Kompensation Kontur','XY contour compensation'],
['XY-Kompensation Löcher','XY hole compensation'],
['Schrumpfung (100 % = keine)','Shrinkage (100% = none)'],
['Infill vor Wänden drucken','Print infill before walls'],
['Fuzzy Skin: Dicke','Fuzzy skin thickness'],
['Fuzzy Skin: Punktabstand','Fuzzy skin point distance'],
['Spiralvase-Modus','Spiral vase mode'],
['Druck-Flow (gesamt)','Print flow (overall)'],
['Einstellung suchen, z. B. Ironing oder Naht','Search setting, e.g. ironing or seam'],
['Infill (%)','Infill (%)'],
['Filamentpreis (€/kg, leer = keine Kostenanzeige)','Filament price (€/kg, empty = no cost display)'],
/* Generator: Vorlagen-Texte, Maße, Voreinstellungen */
['Box mit Steckdeckel für Schrauben & Kleinteile','Box with push-on lid for screws & small parts'],
['Winkel zum Anschrauben, z. B. Regal oder Gehäuse','Bracket to screw on, e.g. shelf or enclosure'],
['Haken für Handtuch, Kabel oder Werkzeug an der Wand','Hook for towel, cable or tool on the wall'],
['Drehknopf für Achsen, rund oder mit D-Profil','Knob for shafts, round or D-profile'],
['Distanzhülse für Schrauben, z. B. M4/M5/M6','Spacer sleeve for screws, e.g. M4/M5/M6'],
['Kabel an Wand oder Möbel schrauben, ohne Kabelbinder','Screw cable to wall or furniture, no zip ties'],
['Montageplatte mit Lochraster zum Anschrauben','Mounting plate with hole grid to screw on'],
['Länge (außen)','Length (outside)'],['Breite (außen)','Width (outside)'],
['Höhe (ohne Deckel)','Height (without lid)'],
['Lippenhöhe Deckel','Lid lip height'],['Deckeltyp','Lid type'],
['Steckdeckel (Lippe innen)','Push-on lid (lip inside)'],
['Schenkel Fuß (Länge)','Foot leg (length)'],
['Schenkel senkrecht (Höhe)','Vertical leg (height)'],
['Löcher je Schenkel','Holes per leg'],
['Lochabstand vom Ende','Hole distance from end'],
['Plattenbreite','Plate width'],['Plattenhöhe','Plate height'],
['Plattendicke','Plate thickness'],
['Hakenlänge (von der Wand)','Hook length (from wall)'],
['Hakenstärke','Hook thickness'],['Hakenbreite','Hook width'],
['Hakenhöhe vom unteren Rand','Hook height from bottom edge'],
['Spitzenhöhe','Tip height'],['Eckenradius Platte','Plate corner radius'],
['Handtuch','Towel'],['Werkzeug schwer','Heavy tool'],
['Groß / griffig','Large / grippy'],
['Achsenloch Ø','Shaft hole Ø'],['Achsenprofil','Shaft profile'],
['Rund','Round'],['D-Profil (abgeflacht)','D-profile (flattened)'],
['Abflachung (nur D-Profil)','Flat (D-profile only)'],
['Außendurchmesser','Outer diameter'],
['Innendurchmesser (Loch)','Inner diameter (hole)'],
['Für M4','For M4'],['Für M5','For M5'],['Für M6','For M6'],
['Kabeldurchmesser','Cable diameter'],
['Breite (entlang Kabel)','Width (along cable)'],
['Bandstärke','Band thickness'],['Fußdicke','Foot thickness'],
['Fußlänge','Foot length'],['1 (einseitig)','1 (one side)'],
['2 (beide Füße)','2 (both feet)'],
['1 dünnes Kabel','1 thin cable'],['Dickes Kabel','Thick cable'],
['Loch Ø','Hole Ø'],['Löcher längs','Holes lengthwise'],
['Löcher quer','Holes crosswise'],
['Randabstand (Lochmitte–Kante)','Edge distance (hole center–edge)'],
['Lochraster','Hole grid'],['Montageplatte groß','Mounting plate large'],
['Schmal','Narrow'],
['Rohr 20 mm','Pipe 20 mm'],['Rohr 32 mm','Pipe 32 mm'],
['Rohr 50 mm','Pipe 50 mm'],
['Vorlage suchen, z. B. Box oder Haken …','Search template, e.g. box or hook …'],
['Eigene Voreinstellung, z. B. Meine Box','Custom preset, e.g. My box'],
/* v2.5.1 Generator maximiert: 70 Vorlagen + Baukasten (EN) */
["Alle", "All"],
["Boxen & Deckel", "Boxes & lids"],
["Halter & Mechanik", "Holders & mechanics"],
["Mechanik", "Mechanics"],
["Schrauben & Muttern", "Screws & nuts"],
["Schilder & Text", "Signs & text"],
["Haushalt", "Household"],
["Baukasten", "Free builder"],
["★ Favoriten", "★ Favorites"],
["Kategorie wählen", "Choose category"],
["Druckbarkeit", "Printability"],
["✓ Bett · ✓ Wand · ✓ Manifold (wasserdicht)", "✓ Bed · ✓ Wall · ✓ Manifold (watertight)"],
["70 Vorlagen plus freier Baukasten: Maße eintragen, Vorschau drehen, ein Tipp bis zum Druck. Offline, kein Konto, keine Cloud – angenehmer als MakerWorld.", "58 templates plus a free builder: enter dimensions, rotate the preview, one tap to print. Offline, no account, no cloud – nicer than MakerWorld."],
["Alle Maße in mm. Flach druckbar, Wandstärke und Bettgröße werden geprüft.", "All dimensions in mm. Prints flat; wall thickness and bed size are checked."],
["Deckel", "Lid"],
["Flacher Deckel mit Lippe", "Flat lid with lip"],
["Scharnier", "Hinge"],
["Zwei Blätter mit Rolle und Stiftloch", "Two leaves with barrel and pin hole"],
["Schnappverschluss", "Snap latch"],
["Platte mit Schnapphaken", "Plate with snap hook"],
["Gewindeeinsatz-Hülse", "Threaded insert sleeve"],
["Hülse für Einschmelz-Gewindeeinsatz", "Sleeve for heat-set threaded insert"],
["Mutternfalle", "Nut trap"],
["Platte mit Sechskant-Tasche", "Plate with hex pocket"],
["Schild mit Text", "Sign with text"],
["Namensschild mit erhabenem Text", "Name sign with raised text"],
["Code-Schild", "Code sign"],
["Schild mit Code-Muster aus Text (nicht als QR versprochen)", "Sign with code pattern from text (not promised as QR)"],
["Handy-/Tablet-Ständer", "Phone/tablet stand"],
["Ständer mit Lippe", "Stand with lip"],
["Werkzeug-Halter", "Tool holder"],
["Leiste mit Löchern für Werkzeug", "Bar with holes for tools"],
["Filament-Clip", "Filament clip"],
["Clip für Filamentende", "Clip for filament end"],
["Spulenhalter", "Spool holder"],
["Spule mit Flanschen und Achsenloch", "Spool with flanges and axle hole"],
["Vase / Topf", "Vase / pot"],
["Vase oder Pflanztopf mit Welle", "Vase or plant pot with wave"],
["Zahnrad", "Gear"],
["Zahnrad mit Achsenloch", "Gear with axle hole"],
["Schraube", "Screw"],
["Schraube mit Gewinderillen und Kopf", "Screw with thread grooves and head"],
["Mutter", "Nut"],
["Sechskantmutter mit Loch", "Hex nut with hole"],
["Unterlegscheibe / Ring / Dichtung", "Washer / ring / seal"],
["Ring, Scheibe oder Dichtung", "Ring, washer or seal"],
["Adapter / Reduzierstück", "Adapter / reducer"],
["Gestufter Hohl-Adapter", "Stepped hollow adapter"],
["Trichter", "Funnel"],
["Trichter mit Rohr", "Funnel with tube"],
["Messlöffel", "Measuring spoon"],
["Löffel mit Griff", "Spoon with handle"],
["Dübel / Stift", "Dowel / pin"],
["Runddübel mit Fasen", "Round dowel with chamfers"],
["Kappe / Abdeckung", "Cap / cover"],
["Runde Kappe über Rohr oder Schraube", "Round cap over tube or screw"],
["Freier Baukasten", "Free builder"],
["Grundformen, Löcher, Muster, Boss, Spiegeln und Skalieren", "Basic shapes, holes, pattern, boss, mirroring and scaling"],
["Lippenhöhe", "Lip height"],
["Lippenwand", "Lip wall"],
["Blattlänge je Seite", "Leaf length per side"],
["Rollen Ø", "Barrel Ø"],
["Stiftloch Ø", "Pin hole Ø"],
["Hakenhöhe", "Hook height"],
["Hakentiefe", "Hook depth"],
["Hakenbreite", "Hook width"],
["Außen Ø", "Outer Ø"],
["Innen Ø", "Inner Ø"],
["Mutter Schlüsselweite", "Nut wrench size"],
["Texthöhe", "Text height"],
["Löcher an/aus", "Holes on/off"],
["Text (A-Z, 0-9)", "Text (A-Z, 0-9)"],
["Musterhöhe", "Pattern height"],
["Module", "Modules"],
["Code-Text", "Code text"],
["Tiefe", "Depth"],
["Rückenhöhe", "Back height"],
["Anzahl Löcher", "Number of holes"],
["Randabstand", "Edge distance"],
["Filament Ø", "Filament Ø"],
["Flansch Ø", "Flange Ø"],
["Spulenbreite", "Spool width"],
["Flanschdicke", "Flange thickness"],
["Naben Ø", "Hub Ø"],
["Welle %", "Wave %"],
["Zähne", "Teeth"],
["Zahntiefe", "Tooth depth"],
["Gewinde Ø", "Thread Ø"],
["Steigung", "Pitch"],
["Kopf Ø", "Head Ø"],
["Kopfhöhe", "Head height"],
["Schlüsselweite", "Wrench size"],
["Außen Ø Seite 1", "Outer Ø side 1"],
["Innen Ø Seite 1", "Inner Ø side 1"],
["Länge Seite 1", "Length side 1"],
["Außen Ø Seite 2", "Outer Ø side 2"],
["Innen Ø Seite 2", "Inner Ø side 2"],
["Länge Seite 2", "Length side 2"],
["Übergang", "Transition"],
["Oben Ø", "Top Ø"],
["Unten innen Ø", "Bottom inner Ø"],
["Rohrlänge", "Tube length"],
["Schalenlänge", "Bowl length"],
["Schalenbreite", "Bowl width"],
["Grifflänge", "Handle length"],
["Griffbreite", "Handle width"],
["Fase", "Chamfer"],
["Grundform", "Basic shape"],
["Quader", "Cuboid"],
["Zylinder", "Cylinder"],
["Kugel", "Sphere"],
["Kegel", "Cone"],
["Torus", "Torus"],
["Text", "Text"],
["Breite / Durchmesser", "Width / diameter"],
["Höhe / Dicke", "Height / thickness"],
["Rundung/Fase", "Rounding/chamfer"],
["Bohrung Ø (0 = keine)", "Hole Ø (0 = none)"],
["Bohrungen Anzahl", "Number of holes"],
["Boss Ø (0 = keiner)", "Boss Ø (0 = none)"],
["Boss-Höhe", "Boss height"],
["Muster Anzahl", "Pattern count"],
["Muster Abstand", "Pattern spacing"],
["Skalierung %", "Scaling %"],
["Spiegeln an/aus", "Mirror on/off"],
["Text (bei Grundform Text)", "Text (for text shape)"],
/* Generator: Fehler/Warnungen (exakte Sätze) */
['Box ist zu klein für diese Wandstärke – innen bliebe fast nichts übrig.','Box is too small for this wall thickness – almost nothing would remain inside.'],
['Höhe bitte größer als Wandstärke + 5 mm.','Please make height larger than wall thickness + 5 mm.'],
['Eckenradius ist zu groß für diese Box.','Corner radius is too large for this box.'],
['Die Löcher laufen in die Ecke – Lochabstand kleiner oder Schenkel länger machen.','The holes run into the corner – reduce hole distance or make legs longer.'],
['Hakenbreite muss deutlich kleiner als die Plattenbreite sein.','Hook width must be clearly smaller than plate width.'],
['Der Haken sitzt zu hoch auf der Platte.','The hook sits too high on the plate.'],
['Hakenlänge ist zu kurz für diese Hakenstärke.','Hook length is too short for this hook thickness.'],
['Eckenradius ist zu groß für diese Platte.','Corner radius is too large for this plate.'],
['Achsenloch ist zu groß für diesen Knopf.','Shaft hole is too large for this knob.'],
['Abflachung ist zu tief – vom Loch bliebe fast nichts übrig.','Flat is too deep – almost nothing of the hole would remain.'],
['Innendurchmesser muss deutlich kleiner als der Außendurchmesser sein.','Inner diameter must be clearly smaller than outer diameter.'],
['Randabstand ist zu groß für die Länge.','Edge distance is too large for the length.'],
['Randabstand ist zu groß für die Breite.','Edge distance is too large for the width.'],
['Platte höher machen','Make plate taller'],
['Auf 5 mm erhöhen','Increase to 5 mm'],
['Auf 1,6 mm erhöhen','Increase to 1.6 mm'],
['2 mm ist ein guter PETG-Standard.','2 mm is a good PETG standard.'],
['4,5 mm passt für M4 / 4er-Schrauben.','4.5 mm fits M4 screws.'],
/* Handbuch: Untertitel + Abschnittstitel */
['Bibliothek, Import, Favoriten, Ordner und Tags','Library, import, favorites, folders and tags'],
['So findest du dich zurecht','Finding your way around'],
['Dateien importieren','Importing files'],
['Eigene Ordner, Tags und Notizen','Your own folders, tags and notes'],
['Slicen Schritt für Schritt','Slicing step by step'],
['Einstellungen und Presets','Settings and presets'],
['„Mein Profil“ importieren','Import “My profile”'],
['Ergebnis und Kosten','Result and costs'],
['Vorlagen-Karten, Schieberegler, Voreinstellungen, Warnungen, Speichern/Slicen/Teilen','Template cards, sliders, presets, warnings, save/slice/share'],
['Teil erzeugen Schritt für Schritt','Creating a part step by step'],
['Freundliche Warnungen','Friendly warnings'],
['Objekte auf der Platte','Objects on the plate'],
['ACE-/AMS-Farben zuweisen','Assign ACE/AMS colors'],
['Ehrliche Grenze: Mehrfarbdruck','Honest limit: multi-color printing'],
['Voraussetzung','Prerequisite'],
['Einrichtung Schritt für Schritt','Setup step by step'],
['Zuordnung, Kamera und ACE über HA','Assignment, camera and ACE via HA'],
['Diagnose: „Was Home Assistant liefert“','Diagnostics: “What Home Assistant provides”'],
['Cloud-Weg (empfohlen)','Cloud route (recommended)'],
['LAN-Weg (nur zuhause, mit Warnung)','LAN route (home only, with warning)'],
['Eine Bestätigung vor Druckstart','One confirmation before print start'],
['Am Drucker einschalten','Turn on at the printer'],
['In der App verbinden','Connect in the app'],
['Standardmäßig aus – nur bei Bedarf an','Off by default – on only when needed'],
['Akku, Wärme und Xiaomi-Einstellungen','Battery, heat and Xiaomi settings'],
['Ehrliche Grenzen','Honest limits'],
['Filament-Verwaltung','Filament management'],
['Benachrichtigungen','Notifications'],
['Sicherung exportieren','Export backup'],
['Sicherung importieren','Import backup'],
['Darstellung','Appearance'],['Drucker-Standards','Printer defaults'],
['Slicer-Standards','Slicer defaults'],
['Home Assistant, Meldungen, Daten','Home Assistant, notifications, data'],
['Wichtig zu wissen','Good to know'],
['App startet nicht / stürzt ab','App does not start / crashes'],
['Verbindung geht nicht','Connection fails'],
['ACE leer oder falsche Farben','ACE empty or wrong colors'],
['Slice-Warnungen und Druck startet nicht','Slice warnings and print does not start'],
['Version und Gerät','Version and device'],['Lizenzen','Licenses'],
['Ehrliche Grenzen auf einen Blick','Honest limits at a glance'],
/* Bibliothek/Mehr/Einstellungen/Sicherung */
['Drucker-Verbindungen (Cloud/LAN) …','Printer connections (cloud/LAN) …'],
['Adresse, Token & Verbindungstest …','Address, token & connection test …'],
['Drucker-Zuordnung …','Printer assignment …'],
['Kamera-Entität …','Camera entity …'],
['Diagnose: Was Home Assistant liefert …','Diagnostics: what Home Assistant provides …'],
['Verbindung trennen …','Disconnect …'],
['davon Einstellungen/Verlauf (localStorage)','of which settings/history (localStorage)'],
['davon importierte Dateien','of which imported files'],
['Kein Absturz-/Fehlerbericht vorhanden.','No crash/error report available.'],
['Letzter App-Fehler:','Last app error:'],
['Fehlerbericht teilen','Share error report'],
['Bericht löschen','Delete report'],
['Archiv und Einstellungen bleiben lokal auf diesem Handy','Archive and settings stay local on this phone'],
['In dieser Reihenfolge stehen die Knöpfe im Slice-Ergebnis (erster = Hauptknopf).','Buttons in the slice result appear in this order (first = main button).'],
['Standardwerte fürs Schnellprofil. Sie gelten sofort für die aktuelle Drucker/Filament-Kombination und für neue Kombinationen.','Defaults for the quick profile. They apply immediately to the current printer/filament combination and to new ones.'],
['Schätzung aus den gespeicherten Daten dieser App, ohne zusätzliche Berechtigung. Die App selbst und ihre Engine kommen noch dazu.','Estimate from this app’s stored data, no extra permission. The app itself and its engine come on top.'],
['Favoriten, Ordner, Tags, Slicer-Profile, Filament und Verlauf als eine Datei sichern oder wiederherstellen','Back up or restore favorites, folders, tags, slicer profiles, filament and history as one file'],
['Verbunden · Status, Steuerung, Kamera und Meldungen','Connected · status, control, camera and notifications'],
['Drucker ohne LAN-Modus steuern und starten · Einrichtung mit Anleitung','Control and start printer without LAN mode · setup with guide'],
['Box, Winkel, Haken, Knopf, Kabelclip und mehr nach Maß erzeugen – Vorschau, Speichern, Slicen, ein Tipp bis zum Druck','Create box, bracket, hook, knob, cable clip and more to size – preview, save, slice, one tap to print'],
['Spulen suchen (Material, Farbe, Hersteller, ACE) …','Search spools (material, color, brand, ACE) …'],
['z. B. Schwarz','e.g. Black'],['z. B. Anycubic','e.g. Anycubic'],
['z. B. Ersatzteile','e.g. Spare parts'],
['z. B. ersatzteil, petg, werkstatt','e.g. spare part, petg, workshop'],
['z. B. passt nur mit Stützen, 0,28 schnell','e.g. fits only with supports, 0.28 fast'],
['Token hier einfügen','Paste token here'],
['nur hier eintragen','enter only here'],
['steht am Drucker unter WLAN','shown on printer under Wi-Fi'],
['Einstellungen → Gerät/Info','Settings → Device/Info'],
['3D wird auf diesem Gerät nicht unterstützt.','3D is not supported on this device.'],
['(leer)','(empty)'],['(offline)','(offline)'],['(aktiv)','(active)'],
['(angepasst)','(customized)'],
/* Drucker/HA/Server Überschriften + Knöpfe */
['ACE-Status über Home Assistant laden','Load ACE status via Home Assistant'],
['Speichern & Status laden','Save & load status'],
['Verbindung trennen (Token löschen)','Disconnect (delete token)'],
['Home Assistant einrichten','Set up Home Assistant'],
['Upload+Start-Aktion','Upload+start action'],
['📷 Kamera','📷 Camera'],
['Die PIN braucht 6 bis 10 Ziffern.','The PIN needs 6 to 10 digits.'],
['Die PIN darf nur aus Ziffern bestehen.','The PIN may only contain digits.'],
['Zum Ändern bitte die alte PIN eingeben.','Please enter the old PIN to change it.'],
['Die neue PIN und die Wiederholung stimmen nicht überein.','The new PIN and its repeat do not match.'],
['gerade gestartet','just started'],
['Wartet auf WLAN/Heimnetz.','Waiting for Wi-Fi/home network.'],
['Server konnte nicht starten.','Server could not start.'],
['Der Server ist aus. Kein Dienst, kein Autostart, keine Last fürs Handy.','The server is off. No service, no autostart, no load on the phone.'],
['Anmelden','Sign in'],['Anmeldung nicht möglich','Sign-in not possible'],
['Sitzung abgelaufen. Bitte PIN erneut eingeben.','Session expired. Please enter the PIN again.'],
['PIN stimmt nicht. Bitte PIN aus der App prüfen und noch einmal eingeben.','PIN is incorrect. Please check the PIN in the app and try again.'],
['Seite nicht gefunden','Page not found'],['Datei nicht gefunden','File not found'],
['Nicht gefunden','Not found'],['Nur lesend','Read-only'],
['Upload fertig','Upload complete'],['Server nicht bereit','Server not ready'],
['Kein Druckstart über Web','No print start via web'],
['Diese Seite gibt es hier nicht.','This page does not exist here.'],
['Datei nicht gefunden.','File not found.'],
['Upload ist ausgeschaltet.','Upload is turned off.'],
['Keine Treffer.','No matches.'],
['Suchen (Name, Ordner, Tag)','Search (name, folder, tag)'],
['Format','Format'],['Upload','Upload'],
['Bitte PIN eingeben.','Please enter PIN.'],
['Letzter Absturz','Last crash'],['Absturzbericht teilen','Share crash report'],
['Dateiauswahl konnte nicht geöffnet werden.','File picker could not be opened.'],
['Import hat nicht geklappt.','Import failed.'],
['Datei konnte nicht gelesen werden.','File could not be read.'],
['Die Datei ist leer.','The file is empty.'],
['Keine Datei ausgewählt.','No file selected.'],
['Ungültiger Pfad','Invalid path'],['Ungültiger Dateiname','Invalid file name'],
['Ungültige Datei','Invalid file'],['Profil','Profile'],
['Upload fertig','Upload complete'],
['Auto-Brim','Auto brim'],['Alle Wände','All walls'],
['Rohr an der Wand halten, beide Füße geschraubt','Hold pipe on wall, both feet screwed'],
['Rohrdurchmesser (außen)','Pipe diameter (outside)'],
['Breite (entlang Rohr)','Width (along pipe)'],
['D-Achse 6 mm','D-shaft 6 mm'],
['Kann mobiles Datenvolumen verbrauchen, besonders bei großen Dateien und Uploads. Nur im eigenen Hotspot-Netz nutzen, nicht offen ins Internet freigeben. PIN bleibt Pflicht','Can use mobile data volume, especially with large files and uploads. Use only in your own hotspot network, never open it to the internet. PIN stays mandatory'],
['Hotspot am Handy einschalten (Android-Einstellungen → Hotspot/Tethering).','Turn on the hotspot on your phone (Android Settings → Hotspot/tethering).'],
['Laptop mit dem Hotspot verbinden.','Connect the laptop to the hotspot.'],
['Danach Server und Hotspot wieder ausschalten.','Afterwards turn the server and hotspot off again.'],
['Adresse von fern (optional, nur https)','Remote address (optional, https only)'],
/* Teile-Bibliothek (EN-Fallback) */
['Verlauf löschen','Delete history'],
['Maße fein einstellen','Fine-tune dimensions'],
['Maße prüfen und ändern (mm)','Check and change dimensions (mm)'],
['In Bibliothek speichern','Save to library'],
['In Bibliothek ansehen','View in library'],
['Schreib in einfachen Worten, was du brauchst. Du siehst danach eine Vorschau und alle Maße und kannst sie ändern. Nichts wird ohne deine Prüfung gedruckt.','Write in simple words what you need. You then see a preview and all dimensions and can change them. Nothing is printed without your check.'],
['Der PC rechnet, das Handy schickt nur die Beschreibung. Nur Heimnetz, Hotspot oder VPN – keine fremde Cloud, kein Konto. Standard: aus. Die PIN bleibt nur in dieser App und kommt nicht in die Sicherung.','The PC computes, the phone only sends the description. Home network, hotspot or VPN only – no third-party cloud, no account. Off by default. The PIN stays only in this app and never goes into the backup.'],
['Schlüssel (nur falls dein Modell einen braucht)','Key (only if your model needs one)'],
['Noch kein Verlauf.','No history yet.'],
['So sieht dein Teil aus. Maße unten prüfen und bei Bedarf ändern.','This is what your part looks like. Check the dimensions below and change them if needed.'],
['Größe (B × T × H)','Size (W × D × H)'],
['Druckbarkeit','Printability'],
['Speichern und Slicen sind noch blockiert, bis Maße, Wandstärke und Bettgröße passen. Ändere die Maße unten oder tippe auf einen Vorschlag.','Saving and slicing are still blocked until dimensions, wall thickness and bed size fit. Change the dimensions below or tap a suggestion.'],
];

/* Muster-/Fachbegriffe: Deutsch = deutscher Name + Fachbegriff
   in Klammern, andere Sprachen = Fachbegriff (Orca-Name).
   Gilt auch für die deutsche Oberfläche (applyI18n mit 'de'
   ersetzt die englischen Reste), damit Deutsch vollständig
   sauber ist. */
var I18N_PATTERNS = {
  'Crosshatch': 'Kreuzschraffur (Crosshatch)',
  'Gyroid': 'Gyroid (Gyroid)', 'Grid': 'Raster (Grid)',
  'Honeycomb': 'Wabe (Honeycomb)',
  '3D-Honeycomb': '3D-Wabe (3D-Honeycomb)',
  'Rectilinear': 'Geradlinig (Rectilinear)',
  'Aligned Rectilinear': 'Ausgerichtet geradlinig (Aligned Rectilinear)',
  'Cubic': 'Kubisch (Cubic)',
  'Adaptive Cubic': 'Adaptiv kubisch (Adaptive Cubic)',
  'Support Cubic': 'Stütz-kubisch (Support Cubic)',
  'Triangles': 'Dreiecke (Triangles)',
  'Tri-Hexagon': 'Dreieck-Sechseck (Tri-Hexagon)',
  'Lightning': 'Blitz (Lightning)',
  'Concentric': 'Konzentrisch (Concentric)',
  'Line': 'Linie (Line)',
  'Hilbert Curve': 'Hilbert-Kurve (Hilbert Curve)',
  'Archimedean Chords': 'Archimedische Sehnen (Archimedean Chords)',
  'Octagram Spiral': 'Achtstern-Spirale (Octagram Spiral)',
  'Monotonic': 'Monoton (Monotonic)',
  'Monotonic Line': 'Monotone Linie (Monotonic Line)',
  'Zig-Zag': 'Zickzack (Zig-Zag)',
  'Rectilinear Grid': 'Geradliniges Raster (Rectilinear Grid)',
  'Classic': 'Klassisch (Classic)', 'Arachne': 'Arachne (Arachne)',
  'Snug': 'Eng anliegend (Snug)', 'Organic': 'Organisch (Organic)',
  'Auto': 'Automatisch (Auto)',
  'Cool Plate': 'Kaltplatte (Cool Plate)',
  'Engineering Plate': 'Technik-Platte (Engineering Plate)',
  'High Temp Plate (PEI)': 'Hochtemperatur-Platte (High Temp Plate, PEI)',
  'Textured PEI Plate': 'Strukturierte PEI-Platte (Textured PEI Plate)',
  'Infill': 'Füllung (Infill)',
  'Infill-Muster': 'Füllmuster (Infill)',
  'Infill-Dichte': 'Fülldichte (Infill)',
  'Infill-Richtung': 'Füllrichtung (Infill)',
  'Infill-Schichten kombinieren': 'Füllschichten kombinieren (Infill)',
  'Mindestfläche für Infill': 'Mindestfläche für Füllung (Infill)',
  'Muster Voll-Infill innen': 'Muster Vollfüllung innen (Infill)',
  'Linienbreite Infill': 'Linienbreite Füllung (Infill)',
  'Überlappung Wand/Infill': 'Überlappung Wand/Füllung (Infill)',
  'Infill vor Wänden drucken': 'Füllung vor Wänden drucken (Infill)',
  'Erste Schicht Infill': 'Erste Schicht Füllung (Infill)',
  'Beschleunigung Infill': 'Beschleunigung Füllung (Infill)',
  'Voll-Infill innen': 'Vollfüllung innen (Infill)',
  'Ironing (Bügeln)': 'Bügeln (Ironing)',
  'Ironing-Flow': 'Bügel-Fluss (Ironing-Flow)',
  'Ironing-Abstand': 'Bügel-Abstand (Ironing)',
  'Ironing-Geschwindigkeit': 'Bügel-Geschwindigkeit (Ironing)',
  'Ironing-Muster': 'Bügel-Muster (Ironing)',
  'Lücken füllen (Gap Fill)': 'Lücken füllen (Gap Fill)',
  'Fuzzy Skin': 'Raue Haut (Fuzzy Skin)',
  'Fuzzy Skin: Dicke': 'Raue Haut: Dicke (Fuzzy Skin)',
  'Fuzzy Skin: Punktabstand': 'Raue Haut: Punktabstand (Fuzzy Skin)',
  'Pressure Advance': 'Druckvorlauf (Pressure Advance)',
  'Pressure Advance aktiv': 'Druckvorlauf aktiv (Pressure Advance)',
  'Flow-Verhältnis': 'Fluss-Verhältnis (Flow)',
  'Druck-Flow (gesamt)': 'Druck-Fluss gesamt (Flow)',
  'Retraction-Länge': 'Rückzug-Länge (Retraction)',
  'Retraction-Geschwindigkeit': 'Rückzug-Geschwindigkeit (Retraction)',
  'Ruck (Jerk)': 'Ruck (Jerk)',
  'Spiralvase-Modus': 'Spiralvasen-Modus (Spiral Vase)'
};

/* Schlüssel-Texte: [key, de, en, es, fr, it, pl, nl, tr].
   Für Einstellungen-Sprachauswahl, Benachrichtigungen (Java-
   Hook) und Server-Weboberfläche (Java-Hook). Platzhalter
   {name} sind in allen Sprachen gleich. */
var I18N_KEYS = [
['settings.language','Sprache','Language','Idioma','Langue','Lingua','Język','Taal','Dil'],
['settings.language.system','Systemsprache','System language','Idioma del sistema','Langue du système','Lingua di sistema','Język systemu','Systeemtaal','Sistem dili'],
['settings.language.note','Wirkt sofort, ohne Neustart. Deutsch ist Standard.','Applies immediately, no restart. German is the default.','Surte efecto al instante, sin reiniciar. El alemán es el predeterminado.','Prend effet immédiatement, sans redémarrage. L’allemand est la langue par défaut.','Ha effetto subito, senza riavvio. Il tedesco è la lingua predefinita.','Działa od razu, bez restartu. Niemiecki jest domyślny.','Werkt direct, zonder herstart. Duits is de standaard.','Anında geçerli olur, yeniden başlatma gerekmez. Varsayılan Almancadır.'],
['settings.language.manualNote','Das Handbuch ist auf Deutsch; Kapitel- und Abschnittstitel sind übersetzt, der Text bleibt deutsch bzw. fällt auf Englisch zurück.','The manual is in German; chapter and section titles are translated, body text stays German or falls back to English.','El manual está en alemán; los títulos están traducidos, el texto queda en alemán o pasa al inglés.','Le manuel est en allemand ; les titres sont traduits, le texte reste en allemand ou passe en anglais.','Il manuale è in tedesco; i titoli sono tradotti, il testo resta in tedesco o passa all’inglese.','Instrukcja jest po niemiecku; tytuły są przetłumaczone, tekst zostaje po niemiecku lub przechodzi na angielski.','De handleiding is in het Duits; titels zijn vertaald, de tekst blijft Duits of valt terug op Engels.','Kılavuz Almancadır; başlıklar çevrilmiştir, metin Almanca kalır veya İngilizceye döner.'],
['notify.channel.printStatus','Druck-Status','Print status','Estado de impresión','État d’impression','Stato di stampa','Status drukowania','Printstatus','Baskı durumu'],
['notify.printDone.title','Druck fertig: {printer}','Print finished: {printer}','Impresión terminada: {printer}','Impression terminée : {printer}','Stampa finita: {printer}','Drukowanie zakończone: {printer}','Print klaar: {printer}','Baskı bitti: {printer}'],
['notify.printDone.text','Der Druck ist fertig. Bitte Teil vom Bett nehmen und Bett sauber machen.','The print is finished. Please remove the part from the bed and clean the bed.','La impresión terminó. Retira la pieza de la cama y límpiala.','L’impression est terminée. Retirez la pièce du plateau et nettoyez-le.','La stampa è finita. Togli il pezzo dal piatto e puliscilo.','Drukowanie zakończone. Zdejmij element ze stołu i wyczyść stół.','De print is klaar. Haal het onderdeel van het bed en maak het bed schoon.','Baskı bitti. Parçayı tabladan alın ve tablayı temizleyin.'],
['notify.printPaused.title','Druck pausiert: {printer}','Print paused: {printer}','Impresión en pausa: {printer}','Impression en pause : {printer}','Stampa in pausa: {printer}','Drukowanie wstrzymane: {printer}','Print gepauzeerd: {printer}','Baskı duraklatıldı: {printer}'],
['notify.printPaused.text','Der Druck ist pausiert.','The print is paused.','La impresión está en pausa.','L’impression est en pause.','La stampa è in pausa.','Drukowanie jest wstrzymane.','De print is gepauzeerd.','Baskı duraklatıldı.'],
['notify.printProblem.title','Druck-Problem: {printer}','Print problem: {printer}','Problema de impresión: {printer}','Problème d’impression : {printer}','Problema di stampa: {printer}','Problem z drukowaniem: {printer}','Printprobleem: {printer}','Baskı sorunu: {printer}'],
['notify.printProblem.text','Der Druck meldet einen Fehler oder wurde abgebrochen. Bitte am Drucker schauen.','The print reports an error or was cancelled. Please check the printer.','La impresión indica un error o fue cancelada. Revisa la impresora.','L’impression signale une erreur ou a été annulée. Vérifiez l’imprimante.','La stampa segnala un errore o è stata annullata. Controlla la stampante.','Drukowanie zgłasza błąd lub zostało anulowane. Sprawdź drukarkę.','De print meldt een fout of is geannuleerd. Controleer de printer.','Baskı hata bildiriyor veya iptal edildi. Lütfen yazıcıya bakın.'],
['notify.server.channel','Lokaler Server','Local server','Servidor local','Serveur local','Server locale','Serwer lokalny','Lokale server','Yerel sunucu'],
['notify.server.starting','Lokaler Server startet …','Local server starting …','Iniciando servidor local …','Démarrage du serveur local …','Avvio del server locale …','Uruchamianie serwera lokalnego …','Lokale server start …','Yerel sunucu başlatılıyor …'],
['notify.server.running','Läuft im Heimnetz: {url} (PIN-Schutz an), nur lesend','Running on home network: {url} (PIN protection on), read-only','En la red doméstica: {url} (PIN activado), solo lectura','Sur le réseau domestique : {url} (PIN activé), lecture seule','In rete domestica: {url} (PIN attivo), sola lettura','Działa w sieci domowej: {url} (ochrona PIN wł.), tylko odczyt','Draait op thuisnetwerk: {url} (PIN-beveiliging aan), alleen lezen','Ev ağında çalışıyor: {url} (PIN koruması açık), salt okunur'],
['notify.server.waitingWifi','Wartet auf WLAN (nur im WLAN eingestellt). Läuft von selbst weiter, sobald WLAN zurück ist.','Waiting for Wi-Fi (Wi-Fi only set). Continues automatically once Wi-Fi is back.','Esperando Wi-Fi (solo Wi-Fi). Continúa solo cuando vuelva el Wi-Fi.','En attente du Wi-Fi (Wi-Fi uniquement). Reprend automatiquement dès le retour du Wi-Fi.','In attesa del Wi-Fi (solo Wi-Fi). Riprende da solo quando il Wi-Fi torna.','Oczekiwanie na Wi-Fi (tylko Wi-Fi). Wznowi się samo, gdy Wi-Fi wróci.','Wachten op wifi (alleen wifi ingesteld). Gaat vanzelf verder zodra wifi terug is.','Wi-Fi bekleniyor (yalnızca Wi-Fi ayarlı). Wi-Fi dönünce kendiliğinden devam eder.'],
['notify.server.noNetwork','Kein Heimnetz gefunden. Sobald das Handy im WLAN/Heimnetz ist, läuft der Server von selbst weiter.','No home network found. As soon as the phone is on Wi-Fi/home network, the server continues automatically.','Sin red doméstica. En cuanto el teléfono esté en Wi-Fi, el servidor continúa solo.','Aucun réseau domestique. Dès que le téléphone est en Wi-Fi, le serveur reprend automatiquement.','Nessuna rete domestica. Appena il telefono è in Wi-Fi, il server riprende da solo.','Nie znaleziono sieci domowej. Gdy telefon będzie w Wi-Fi, serwer wznowi się sam.','Geen thuisnetwerk gevonden. Zodra de telefoon op wifi is, gaat de server vanzelf verder.','Ev ağı bulunamadı. Telefon Wi-Fi’ye bağlanınca sunucu kendiliğinden devam eder.'],
['notify.server.portBusy','Server konnte auf {address} nicht starten (Port belegt?). Neuer Versuch läuft automatisch.','Server could not start on {address} (port busy?). Retrying automatically.','El servidor no pudo iniciar en {address} (¿puerto ocupado?). Reintento automático.','Le serveur n’a pas pu démarrer sur {address} (port occupé ?). Nouvel essai automatique.','Il server non è partito su {address} (porta occupata?). Nuovo tentativo automatico.','Serwer nie mógł wystartować na {address} (port zajęty?). Ponowna próba automatycznie.','Server kon niet starten op {address} (poort bezet?). Nieuwe poging automatisch.','Sunucu {address} üzerinde başlatılamadı (port dolu mu?). Otomatik yeniden deneniyor.'],
['notify.crash.title','Letzter Absturz','Last crash','Último cierre','Dernier plantage','Ultimo arresto','Ostatnia awaria','Laatste crash','Son çökme'],
['notify.crash.share','Absturzbericht teilen','Share crash report','Compartir informe de cierre','Partager le rapport de plantage','Condividi rapporto di arresto','Udostępnij raport awarii','Crashrapport delen','Çökme raporunu paylaş'],
['server.title.library','Bibliothek','Library','Biblioteca','Bibliothèque','Libreria','Biblioteka','Bibliotheek','Kütüphane'],
['server.title.printer','Drucker','Printer','Impresora','Imprimante','Stampante','Drukarka','Printer','Yazıcı'],
['server.title.upload','Upload','Upload','Subida','Envoi','Caricamento','Wysyłanie','Upload','Yükleme'],
['server.title.login','Anmelden','Sign in','Iniciar sesión','Se connecter','Accedi','Zaloguj','Aanmelden','Giriş yap'],
['server.nav.library','Bibliothek','Library','Biblioteca','Bibliothèque','Libreria','Biblioteka','Bibliotheek','Kütüphane'],
['server.nav.printer','Drucker','Printer','Impresora','Imprimante','Stampante','Drukarka','Printer','Yazıcı'],
['server.nav.upload','Upload','Upload','Subida','Envoi','Caricamento','Wysyłanie','Upload','Yükleme'],
['server.subtitle','Lokaler Server · nur Heimnetz/Hotspot','Local server · home network/hotspot only','Servidor local · solo red doméstica/punto de acceso','Serveur local · réseau domestique/point d’accès uniquement','Server locale · solo rete domestica/hotspot','Serwer lokalny · tylko sieć domowa/hotspot','Lokale server · alleen thuisnetwerk/hotspot','Yerel sunucu · yalnızca ev ağı/erişim noktası'],
['server.search.placeholder','Suchen (Name, Ordner, Tag)','Search (name, folder, tag)','Buscar (nombre, carpeta, etiqueta)','Rechercher (nom, dossier, étiquette)','Cerca (nome, cartella, tag)','Szukaj (nazwa, folder, tag)','Zoeken (naam, map, tag)','Ara (ad, klasör, etiket)'],
['server.noMatches','Keine Treffer.','No matches.','Sin resultados.','Aucun résultat.','Nessun risultato.','Brak wyników.','Geen resultaten.','Sonuç yok.'],
['server.notFound','Nicht gefunden','Not found','No encontrado','Introuvable','Non trovato','Nie znaleziono','Niet gevonden','Bulunamadı'],
['server.fileNotFound','Datei nicht gefunden.','File not found.','Archivo no encontrado.','Fichier introuvable.','File non trovato.','Nie znaleziono pliku.','Bestand niet gevonden.','Dosya bulunamadı.'],
['server.readOnly','Nur lesend','Read-only','Solo lectura','Lecture seule','Sola lettura','Tylko odczyt','Alleen lezen','Salt okunur'],
['server.uploadOff','Upload ist ausgeschaltet.','Upload is turned off.','La subida está desactivada.','L’envoi est désactivé.','Il caricamento è disattivato.','Wysyłanie jest wyłączone.','Upload is uitgeschakeld.','Yükleme kapalı.'],
['server.uploadDone','Upload fertig','Upload complete','Subida completa','Envoi terminé','Caricamento completato','Wysyłanie zakończone','Upload klaar','Yükleme bitti'],
['server.pin.prompt','Bitte PIN eingeben.','Please enter PIN.','Introduce el PIN.','Veuillez saisir le PIN.','Inserisci il PIN.','Wpisz PIN.','Voer PIN in.','Lütfen PIN girin.'],
['server.pin.wrong','Falsche PIN.','Wrong PIN.','PIN incorrecto.','PIN incorrect.','PIN errato.','Błędny PIN.','Verkeerde PIN.','Yanlış PIN.'],
['server.noPrintStart','Kein Druckstart über Web','No print start via web','Sin inicio de impresión por web','Pas de démarrage d’impression via le web','Nessun avvio stampa via web','Brak startu drukowania przez web','Geen printstart via web','Web üzerinden baskı başlatılamaz'],
['server.rejected','Anmeldung nicht möglich','Sign-in not possible','Inicio de sesión no posible','Connexion impossible','Accesso non possibile','Logowanie niemożliwe','Aanmelden niet mogelijk','Giriş yapılamıyor'],
['server.sessionExpired','Sitzung abgelaufen. Bitte PIN erneut eingeben.','Session expired. Please enter the PIN again.','Sesión caducada. Introduce el PIN de nuevo.','Session expirée. Veuillez saisir à nouveau le PIN.','Sessione scaduta. Inserisci di nuovo il PIN.','Sesja wygasła. Wpisz PIN ponownie.','Sessie verlopen. Voer de PIN opnieuw in.','Oturum süresi doldu. Lütfen PIN’i tekrar girin.'],
['server.pin.wrongHelp','PIN stimmt nicht. Bitte PIN aus der App prüfen und noch einmal eingeben.','PIN is incorrect. Please check the PIN in the app and try again.','PIN incorrecto. Comprueba el PIN en la app e inténtalo de nuevo.','PIN incorrect. Vérifiez le PIN dans l’application et réessayez.','PIN errato. Controlla il PIN nell’app e riprova.','Błędny PIN. Sprawdź PIN w aplikacji i spróbuj ponownie.','Verkeerde PIN. Controleer de PIN in de app en probeer opnieuw.','PIN yanlış. Lütfen uygulamadaki PIN’i kontrol edip tekrar deneyin.'],
['server.notReady','Server nicht bereit','Server not ready','Servidor no listo','Serveur non prêt','Server non pronto','Serwer niegotowy','Server niet klaar','Sunucu hazır değil'],
['common.files.count','{count} Dateien','{count} files','{count} archivos','{count} fichiers','{count} file','{count} plików','{count} bestanden','{count} dosya'],
['common.layerOf','Schicht {current} von {total}','Layer {current} of {total}','Capa {current} de {total}','Couche {current} sur {total}','Strato {current} di {total}','Warstwa {current} z {total}','Laag {current} van {total}','Katman {current} / {total}'],
['common.temp','{value} °C','{value} °C','{value} °C','{value} °C','{value} °C','{value} °C','{value} °C','{value} °C'],
['common.mm','{value} mm','{value} mm','{value} mm','{value} mm','{value} mm','{value} mm','{value} mm','{value} mm']
];

/* Muster-Regeln für Texte mit Zahlen/Namen. Vorlage je Sprache,
   {1} = Rohwert, {1n} = Zahl im Sprachformat (Dezimalzeichen).
   Fehlt eine Sprache, gilt die englische Vorlage. */
var I18N_RULES = [
[/^Schritt (\d+) von (\d+): (.+)$/, {en:'Step {1} of {2}: {3}',es:'Paso {1} de {2}: {3}',fr:'Étape {1} sur {2} : {3}',it:'Passaggio {1} di {2}: {3}',pl:'Krok {1} z {2}: {3}',nl:'Stap {1} van {2}: {3}',tr:'Adım {1} / {2}: {3}'}],
[/^(\d+) Dateien$/, {en:'{1} files',es:'{1} archivos',fr:'{1} fichiers',it:'{1} file',pl:'{1} plików',nl:'{1} bestanden',tr:'{1} dosya'}],
[/^(\d+) Datei$/, {en:'{1} file',es:'{1} archivo',fr:'{1} fichier',it:'{1} file',pl:'{1} plik',nl:'{1} bestand',tr:'{1} dosya'}],
[/^(\d+) Einträge$/, {en:'{1} entries',es:'{1} entradas',fr:'{1} entrées',it:'{1} voci',pl:'{1} wpisów',nl:'{1} items',tr:'{1} kayıt'}],
[/^(\d+) Eintrag$/, {en:'{1} entry',es:'{1} entrada',fr:'{1} entrée',it:'{1} voce',pl:'{1} wpis',nl:'{1} item',tr:'{1} kayıt'}],
[/^(\d+) Spulen$/, {en:'{1} spools',es:'{1} bobinas',fr:'{1} bobines',it:'{1} bobine',pl:'{1} szpul',nl:'{1} spoelen',tr:'{1} makara'}],
[/^(\d+) Spule$/, {en:'{1} spool',es:'{1} bobina',fr:'{1} bobine',it:'{1} bobina',pl:'{1} szpula',nl:'{1} spoel',tr:'{1} makara'}],
[/^(\d+) Objekte$/, {en:'{1} objects',es:'{1} objetos',fr:'{1} objets',it:'{1} oggetti',pl:'{1} obiektów',nl:'{1} objecten',tr:'{1} nesne'}],
[/^(\d+) Objekt$/, {en:'{1} object',es:'{1} objeto',fr:'{1} objet',it:'{1} oggetto',pl:'{1} obiekt',nl:'{1} object',tr:'{1} nesne'}],
[/^(\d+) Schichten$/, {en:'{1} layers',es:'{1} capas',fr:'{1} couches',it:'{1} strati',pl:'{1} warstw',nl:'{1} lagen',tr:'{1} katman'}],
[/^(\d+) % übrig$/, {en:'{1}% left',es:'queda {1} %',fr:'{1} % restant',it:'{1}% rimasto',pl:'zostało {1}%',nl:'{1}% over',tr:'%{1} kaldı'}],
[/^Schicht (\d+) von (\d+)$/, {en:'Layer {1} of {2}',es:'Capa {1} de {2}',fr:'Couche {1} sur {2}',it:'Strato {1} di {2}',pl:'Warstwa {1} z {2}',nl:'Laag {1} van {2}',tr:'Katman {1} / {2}'}],
[/^Slot (\d+)$/, {en:'Slot {1}',es:'Ranura {1}',fr:'Emplacement {1}',it:'Slot {1}',pl:'Slot {1}',nl:'Slot {1}',tr:'Yuva {1}'}],
[/^ACE-Slot (\d+)$/, {en:'ACE slot {1}',es:'Ranura ACE {1}',fr:'Emplacement ACE {1}',it:'Slot ACE {1}',pl:'Slot ACE {1}',nl:'ACE-slot {1}',tr:'ACE yuvası {1}'}],
[/^Version ([\d.]+) · Android 16$/, {en:'Version {1} · Android 16',es:'Versión {1} · Android 16',fr:'Version {1} · Android 16',it:'Versione {1} · Android 16',pl:'Wersja {1} · Android 16',nl:'Versie {1} · Android 16',tr:'Sürüm {1} · Android 16'}],
[/^([\d,]+) mm \(fein\)$/, {en:'{1n} mm (fine)',es:'{1n} mm (fino)',fr:'{1n} mm (fin)',it:'{1n} mm (fine)',pl:'{1n} mm (drobne)',nl:'{1n} mm (fijn)',tr:'{1n} mm (ince)'}],
[/^([\d,]+) mm \(Standard\)$/, {en:'{1n} mm (standard)',es:'{1n} mm (estándar)',fr:'{1n} mm (standard)',it:'{1n} mm (standard)',pl:'{1n} mm (standard)',nl:'{1n} mm (standaard)',tr:'{1n} mm (standart)'}],
[/^([\d,]+) mm \(schnell\)$/, {en:'{1n} mm (fast)',es:'{1n} mm (rápido)',fr:'{1n} mm (rapide)',it:'{1n} mm (veloce)',pl:'{1n} mm (szybkie)',nl:'{1n} mm (snel)',tr:'{1n} mm (hızlı)'}],
[/^([\d,]+) (mm|°C|g|kg|MB|KB|%|mm\/s|s)$/, {en:'{1n} {2}'}],
[/^([\d,]+) Std\.$/, {en:'{1n} h',es:'{1n} h',fr:'{1n} h',it:'{1n} h',pl:'{1n} godz.',nl:'{1n} u',tr:'{1n} sa'}],
[/^([\d,]+) Min\.$/, {en:'{1n} min',es:'{1n} min',fr:'{1n} min',it:'{1n} min',pl:'{1n} min',nl:'{1n} min',tr:'{1n} dk'}],
[/^([\d,]+) Sek\.$/, {en:'{1n} s',es:'{1n} s',fr:'{1n} s',it:'{1n} s',pl:'{1n} s',nl:'{1n} s',tr:'{1n} sn'}],
[/^ca\. ([\d,]+) (mm|°C|g|MB|KB)$/, {en:'approx. {1n} {2}',es:'aprox. {1n} {2}',fr:'env. {1n} {2}',it:'circa {1n} {2}',pl:'ok. {1n} {2}',nl:'ca. {1n} {2}',tr:'yakl. {1n} {2}'}],
[/^(.+) ist jetzt in „(.+)“\.$/, {en:'{1} is now in “{2}”.',es:'{1} está ahora en «{2}».',fr:'{1} est maintenant dans « {2} ».',it:'{1} è ora in «{2}».',pl:'{1} jest teraz w „{2}”.',nl:'{1} staat nu in „{2}”.',tr:'{1} şimdi „{2}” içinde.'}],
[/^Alle (\d+) Verlauf-Einträge werden gelöscht\. Das lässt sich nicht rückgängig machen\.$/, {en:'All {1} history entries will be deleted. This cannot be undone.'}],
/* Generator-Warnungen mit Zahlen */
[/^(.+) ([\d,]+) mm ist sehr dünn und bricht leicht\. 1,6 mm hält besser \(PETG, 3 Wände\)\.$/, {en:'{1} {2n} mm is very thin and breaks easily. 1.6 mm holds better (PETG, 3 walls).'}],
[/^Ein Loch sitzt nur ([\d,]+) mm vom Rand \(Loch Ø ([\d,]+) mm\) – da reißt es leicht aus\. Mindestens 2–3 mm Rand lassen\.$/, {en:'A hole is only {1n} mm from the edge (hole Ø {2n} mm) – it tears out easily. Leave at least 2–3 mm edge.'}],
[/^Lippe auf ([\d,]+) mm kürzen$/, {en:'Shorten lip to {1n} mm'}],
[/^Breite auf ([\d,]+) mm$/, {en:'Width to {1n} mm'}],
[/^Lochabstand auf ([\d,]+) mm$/, {en:'Hole distance to {1n} mm'}],
[/^Fuß auf ([\d,]+) mm verlängern$/, {en:'Extend foot to {1n} mm'}],
[/^Platte auf ([\d,]+) mm verlängern$/, {en:'Extend plate to {1n} mm'}],
[/^Platte auf ([\d,]+) mm verbreitern$/, {en:'Widen plate to {1n} mm'}],
[/^Durchmesser auf ([\d,]+) mm$/, {en:'Diameter to {1n} mm'}],
[/^Außen-Ø auf ([\d,]+) mm$/, {en:'Outer Ø to {1n} mm'}],
[/^Randabstand auf ([\d,]+) mm$/, {en:'Edge distance to {1n} mm'}],
[/^(.+) bitte mindestens 3 mm eintragen\.$/, {en:'Please enter at least 3 mm for {1}.'}],
[/^Fußdicke ist zu groß für den Bogen \(muss unter ([\d,]+) mm bleiben\)\.$/, {en:'Foot thickness is too large for the arch (must stay under {1n} mm).'}],
[/^Die Breite ist knapp für ein Ø ([\d,]+)-Loch\. ([\d,]+) mm Breite hält besser\.$/, {en:'The width is tight for a Ø {1n} hole. {2n} mm width holds better.'}],
[/^Hakenstärke ([\d,]+) mm trägt kaum was\. 5 mm ist ein guter Start\.$/, {en:'Hook thickness {1n} mm carries hardly anything. 5 mm is a good start.'}],
[/^Zwischen Achsenloch und Außenwand sind nur ([\d,]+) mm Material\.$/, {en:'Between shaft hole and outer wall there is only {1n} mm of material.'}],
[/^Wand ([\d,]+) mm ist sehr dünn\. Außen-Ø ([\d,]+) mm gibt 1,6 mm Wand\.$/, {en:'Wall {1n} mm is very thin. Outer Ø {2n} mm gives a 1.6 mm wall.'}],
[/^Die Deckel-Lippe ist länger als die Box innen tief ist – der Deckel sitzt dann nicht bündig\.$/, {en:'The lid lip is longer than the box is deep inside – the lid will not sit flush.'}],
[/^Die Löcher längs sitzen nur ([\d,]+) mm auseinander \(Ø ([\d,]+)\) – zwischen ihnen bleibt kaum Material\.$/, {en:'The lengthwise holes are only {1n} mm apart (Ø {2n}) – hardly any material remains between them.'}],
[/^Die Löcher quer sitzen nur ([\d,]+) mm auseinander \(Ø ([\d,]+)\)\.$/, {en:'The crosswise holes are only {1n} mm apart (Ø {2n}).'}],
[/^„(.+)“ bitte als Zahl über 0 eintragen \(mm\)\.$/, {en:'Please enter “{1}” as a number above 0 (mm).'}],
[/^„(.+)“ ist mit ([\d,]+) mm unrealistisch groß\.$/, {en:'“{1}” at {2n} mm is unrealistically large.'}],
[/^Das Teil ist ([\d,]+) × ([\d,]+) mm groß, das Bett vom (.+) hat (\d+) × (\d+) mm\. So passt es nicht drauf( \(Box \+ Deckel nebeneinander\))?\.$/, {en:'The part is {1n} × {2n} mm, the bed of the {3} is {4} × {5} mm. It does not fit like this.'}],
[/^Auf Bettgröße verkleinern$/, {en:'Shrink to bed size',es:'Reducir al tamaño de la cama',fr:'Réduire à la taille du plateau',it:'Riduci alla dimensione del piatto',pl:'Zmniejsz do rozmiaru stołu',nl:'Verkleinen naar bedgrootte',tr:'Tabla boyutuna küçült'}],
[/^Vorlage nicht gefunden\.$/, {en:'Template not found.',es:'Plantilla no encontrada.',fr:'Modèle introuvable.',it:'Modello non trovato.',pl:'Nie znaleziono szablonu.',nl:'Sjabloon niet gevonden.',tr:'Şablon bulunamadı.'}],
[/^Bett · ([✓⚠]) Wand · ([✓⚠]) Manifold \(wasserdicht\)$/, {en:'Bed · {1} Wall · {2} Manifold (watertight)'}],
[/^Vorlagen \((\d+)\)$/, {en:'Templates ({1})'}],
[/^Geometrie ist ungültig \(Volumen ≤ 0\)\. Bitte Maße prüfen\.$/, {en:'Geometry is invalid (volume ≤ 0). Please check dimensions.'}]
];

/* ---------- Nachschlage-Tabellen aufbauen ---------- */
var I18N_BY_DE = {};   /* de -> {en,es,...} */
var I18N_BY_KEY = {};  /* key -> {de,en,...} */
(function buildI18n() {
  var langs = I18N_LANGUAGES;
  I18N_CORE.forEach(function (row) {
    var entry = {};
    for (var i = 1; i < langs.length; i++) {
      if (row[i]) entry[langs[i]] = row[i];
    }
    I18N_BY_DE[row[0]] = entry;
  });
  I18N_EN.forEach(function (row) {
    if (!I18N_BY_DE[row[0]]) I18N_BY_DE[row[0]] = {};
    if (!I18N_BY_DE[row[0]].en) I18N_BY_DE[row[0]].en = row[1];
  });
  I18N_KEYS.forEach(function (row) {
    var entry = {};
    for (var i = 0; i < langs.length; i++) {
      if (row[i + 1]) entry[langs[i]] = row[i + 1];
    }
    I18N_BY_KEY[row[0]] = entry;
    if (entry.de && !I18N_BY_DE[entry.de]) {
      var copy = {};
      langs.forEach(function (l) {
        if (l !== 'de' && entry[l]) copy[l] = entry[l];
      });
      I18N_BY_DE[entry.de] = copy;
    }
  });
})();

/* ---------- Sprache bestimmen / speichern ---------- */
function i18nNormalizeChoice(choice) {
  if (choice === 'system') return 'system';
  return I18N_LANGUAGES.indexOf(choice) >= 0 ? choice : 'de';
}
function i18nResolveSystem(systemLanguage) {
  var raw = String(systemLanguage || '').toLowerCase();
  var code = raw.split(/[-_]/)[0];
  return I18N_LANGUAGES.indexOf(code) >= 0 ? code : 'en';
}
function i18nResolve(choice, systemLanguage) {
  choice = i18nNormalizeChoice(choice);
  if (choice !== 'system') return choice;
  return i18nResolveSystem(systemLanguage);
}
function i18nSystemLanguage() {
  try {
    if (typeof navigator !== 'undefined') {
      return (navigator.languages && navigator.languages[0]) ||
        navigator.language || '';
    }
  } catch (e) { /* egal */ }
  return '';
}
function i18nStoredChoice() {
  try {
    if (typeof localStorage !== 'undefined') {
      var raw = localStorage.getItem(I18N_STORAGE_KEY);
      if (raw) {
        try { return i18nNormalizeChoice(JSON.parse(raw)); }
        catch (e) { return i18nNormalizeChoice(raw); }
      }
    }
  } catch (e) { /* Standard Deutsch */ }
  return 'de';
}
var i18nChoice = null;      /* system|de|en|... */
var i18nLanguage = null;    /* aufgelöst: de|en|... */
function currentLanguageChoice() {
  if (i18nChoice === null) i18nChoice = i18nStoredChoice();
  return i18nChoice;
}
function currentLanguage() {
  if (i18nLanguage === null) {
    i18nLanguage = i18nResolve(currentLanguageChoice(),
      i18nSystemLanguage());
  }
  return i18nLanguage;
}

/* ---------- Zahlen / Temperaturen ---------- */
function formatNumber(value, lang, decimals) {
  lang = I18N_LANGUAGES.indexOf(lang) >= 0 ? lang
    : currentLanguage();
  var num = Number(value);
  if (!isFinite(num)) return String(value);
  var text = (typeof decimals === 'number')
    ? num.toFixed(decimals) : String(num);
  var sep = I18N_DECIMAL[lang] || ',';
  return sep === '.' ? text : text.replace('.', sep);
}
function formatTemp(value, lang) {
  return formatNumber(value, lang) + ' °C';
}
function formatMm(value, lang, decimals) {
  return formatNumber(value, lang, decimals) + ' mm';
}
/* Deutsche Zahl ("1,6") in Zielsprache umformatieren. */
function i18nReformatGermanNumber(text, lang) {
  var match = /^(-?\d+)(?:,(\d+))?$/.exec(String(text).trim());
  if (!match) return String(text);
  var decimals = match[2] ? match[2].length : 0;
  var value = parseFloat(match[1] +
    (match[2] ? '.' + match[2] : ''));
  return formatNumber(value, lang, decimals);
}

/* ---------- Schlüssel-Texte t() ---------- */
function t(key, params, lang) {
  lang = I18N_LANGUAGES.indexOf(lang) >= 0 ? lang
    : currentLanguage();
  var entry = I18N_BY_KEY[key];
  var text = entry
    ? (entry[lang] || entry.en || entry.de || key) : key;
  if (params) {
    text = text.replace(/\{(\w+)\}/g, function (whole, name) {
      return Object.prototype.hasOwnProperty.call(params, name)
        ? String(params[name]) : whole;
    });
  }
  return text;
}

/* ---------- Deutschen Oberflächentext übersetzen ---------- */
function translateText(source, lang) {
  if (typeof source !== 'string' || !source) return source;
  lang = I18N_LANGUAGES.indexOf(lang) >= 0 ? lang
    : currentLanguage();
  var lead = /^\s*/.exec(source)[0];
  var trail = /\s*$/.exec(source)[0];
  var core = source.slice(lead.length,
    source.length - trail.length);
  if (!core) return source;
  /* Führende Symbole/Emoji (☰ ★ ⚙ 🌐 …) abtrennen und behalten. */
  var symbol = '';
  var symbolMatch = /^([^\p{L}\p{N}„“"'(]+)\s+/u.exec(core);
  if (symbolMatch && /[☰★⚙🌐📷🏠☁⛨✚▦◉≣🖨‹›↑↓✓⚠]/.test(symbolMatch[1])) {
    symbol = symbolMatch[1] + ' ';
    core = core.slice(symbolMatch[0].length);
  }
  var out = null;
  if (lang === 'de') {
    /* Deutsch sauber: Fachbegriffe mit deutschem Namen. */
    out = I18N_PATTERNS[core] || core;
  } else if (I18N_PATTERNS[core]) {
    out = core; /* andere Sprachen: Fachbegriff */
  } else {
    var entry = I18N_BY_DE[core];
    if (entry) out = entry[lang] || entry.en || null;
    if (!out) {
      for (var i = 0; i < I18N_RULES.length; i++) {
        var m = I18N_RULES[i][0].exec(core);
        if (!m) continue;
        var template = I18N_RULES[i][1][lang] ||
          I18N_RULES[i][1].en;
        if (!template) break;
        out = template.replace(/\{(\d+)(n?)\}/g,
          function (whole, index, numeric) {
            var value = m[Number(index)] || '';
            return numeric
              ? i18nReformatGermanNumber(value, lang) : value;
          });
        break;
      }
    }
    if (!out) out = core; /* unbekannt: deutsch statt kaputt */
  }
  return lead + symbol + out + trail;
}

/* ---------- DOM-Schicht ---------- */
var I18N_ATTRS = ['placeholder', 'title', 'aria-label'];
var i18nOriginalText = (typeof WeakMap !== 'undefined')
  ? new WeakMap() : null;
var i18nOriginalAttrs = (typeof WeakMap !== 'undefined')
  ? new WeakMap() : null;
var i18nObserver = null;
var i18nAppliedLang = null;
var i18nApplying = false;

function i18nSkipped(node) {
  var el = node.nodeType === 1 ? node : node.parentElement;
  while (el) {
    var tag = (el.tagName || '').toLowerCase();
    if (tag === 'script' || tag === 'style' ||
        tag === 'textarea' || tag === 'code' || tag === 'pre') {
      return true;
    }
    if (el.hasAttribute && (el.hasAttribute('data-i18n-skip') ||
        el.getAttribute('contenteditable') === 'true')) {
      return true;
    }
    el = el.parentElement;
  }
  return false;
}
function i18nTranslateNode(node, lang) {
  if (!i18nOriginalText.has(node)) {
    i18nOriginalText.set(node, node.nodeValue);
  }
  var original = i18nOriginalText.get(node);
  var translated = translateText(original, lang);
  if (node.nodeValue !== translated) node.nodeValue = translated;
}
function i18nTranslateElement(el, lang) {
  if (!el.getAttribute) return;
  var stored = i18nOriginalAttrs.get(el) || {};
  var changed = false;
  I18N_ATTRS.forEach(function (attr) {
    if (!(attr in stored)) {
      var value = el.getAttribute(attr);
      if (value === null) return;
      stored[attr] = value;
      changed = true;
    }
    var translated = translateText(stored[attr], lang);
    if (el.getAttribute(attr) !== translated) {
      el.setAttribute(attr, translated);
    }
  });
  if (changed) i18nOriginalAttrs.set(el, stored);
}
/* Übersetzt root (Standard: ganzes Dokument) in die aktuelle
   Sprache. Idempotent und umkehrbar: immer aus dem gemerkten
   deutschen Original, nie aus schon übersetztem Text. */
function applyI18n(root, lang) {
  if (typeof document === 'undefined') return;
  lang = I18N_LANGUAGES.indexOf(lang) >= 0 ? lang
    : currentLanguage();
  root = root || document.body || document.documentElement;
  if (!root) return;
  /* Deutsch ist das Original: kein DOM-Durchlauf bei jedem
     Render. Nur beim Wechsel zurück auf Deutsch einmal
     wiederherstellen. Das war ein Haupt-Hänger. */
  if (lang === 'de' && i18nAppliedLang === 'de' &&
      root === (document.body || document.documentElement)) return;
  if (root === (document.body || document.documentElement)) {
    i18nAppliedLang = lang;
  }
  i18nApplying = true;
  try {
    if (root.nodeType === 3) {
      if (!i18nSkipped(root)) i18nTranslateNode(root, lang);
      return;
    }
    if (root.nodeType === 1 && !i18nSkipped(root)) {
      i18nTranslateElement(root, lang);
    }
    if (root.querySelectorAll) {
      root.querySelectorAll('*').forEach(function (el) {
        if (!i18nSkipped(el)) i18nTranslateElement(el, lang);
      });
    }
    if (typeof document.createTreeWalker === 'function' &&
        typeof NodeFilter !== 'undefined') {
      var walker = document.createTreeWalker(root,
        NodeFilter.SHOW_TEXT);
      var node;
      while ((node = walker.nextNode())) {
        if (!i18nSkipped(node)) i18nTranslateNode(node, lang);
      }
    }
    if (document.documentElement) {
      document.documentElement.lang = lang;
    }
  } finally {
    i18nApplying = false;
  }
}
function i18nObserve() {
  if (typeof document === 'undefined' ||
      typeof MutationObserver === 'undefined' || i18nObserver) {
    return;
  }
  i18nObserver = new MutationObserver(function (mutations) {
    if (i18nApplying) return;
    var lang = currentLanguage();
    if (lang === 'de') return; /* Originalsprache: nichts tun */
    i18nApplying = true;
    try {
      mutations.forEach(function (mutation) {
        if (mutation.type === 'attributes') {
          var el = mutation.target;
          var attr = mutation.attributeName;
          var stored = i18nOriginalAttrs.get(el) || {};
          var value = el.getAttribute(attr);
          if (value !== null && value !== stored[attr] &&
              value !== translateText(stored[attr] || '', lang)) {
            stored[attr] = value;
            i18nOriginalAttrs.set(el, stored);
          }
          if (!i18nSkipped(el)) i18nTranslateElement(el, lang);
        }
        if (mutation.type === 'characterData') {
          /* Neuer deutscher Text (Render): Original erneuern,
             außer es ist unsere eigene Übersetzung. */
          var node = mutation.target;
          var known = i18nOriginalText.get(node);
          if (known === undefined ||
              (node.nodeValue !== known &&
               node.nodeValue !== translateText(known, lang))) {
            i18nOriginalText.set(node, node.nodeValue);
          }
          if (!i18nSkipped(node)) i18nTranslateNode(node, lang);
        }
        mutation.addedNodes.forEach(function (added) {
          if (added.nodeType === 3) {
            if (!i18nSkipped(added)) {
              i18nTranslateNode(added, lang);
            }
          } else if (added.nodeType === 1) {
            applyI18n(added, lang);
          }
        });
      });
    } finally {
      i18nApplying = false;
    }
  });
  var target = document.body || document.documentElement;
  if (target) {
    i18nObserver.observe(target, {
      childList: true, subtree: true, characterData: true,
      attributes: true, attributeFilter: I18N_ATTRS
    });
  }
}
/* Einmal beim Start aufrufen (Hook: nach erstem Render in
   app.js, oder direkt nach DOMContentLoaded). */
function initI18n() {
  currentLanguage();
  applyI18n();
  i18nObserve();
  return currentLanguage();
}
/* Sprachauswahl setzen: speichert, wirkt sofort ohne Neustart
   (ganze Oberfläche neu übersetzen, Observer bleibt aktiv).
   Rückgabe: aufgelöste Sprache. Optionaler Hook für Java:
   window.__languageChanged && window.__languageChanged(lang)
   wird aufgerufen, falls der Koordinator ihn setzt (z. B. um
   die Sprache an Benachrichtigungen/Server zu geben). */
function setLanguage(choice) {
  i18nChoice = i18nNormalizeChoice(choice);
  i18nLanguage = i18nResolve(i18nChoice, i18nSystemLanguage());
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(I18N_STORAGE_KEY,
        JSON.stringify(i18nChoice));
    }
  } catch (e) { /* Auswahl gilt trotzdem für diese Sitzung */ }
  applyI18n();
  i18nObserve();
  if (typeof window !== 'undefined' &&
      typeof window.__languageChanged === 'function') {
    try { window.__languageChanged(i18nLanguage); }
    catch (e) { /* Hook darf Sprache nicht kaputt machen */ }
  }
  return i18nLanguage;
}
/* Für das Einstellungen-<select>: [[wert, Beschriftung], …],
   Beschriftung in der aktuellen Sprache, Sprachnamen selbst
   immer in der eigenen Sprache (Deutsch, English, Español …). */
function languageOptions(lang) {
  lang = I18N_LANGUAGES.indexOf(lang) >= 0 ? lang
    : currentLanguage();
  var options = [['system',
    t('settings.language.system', null, lang) + ' (' +
    I18N_LANGUAGE_NAMES[i18nResolveSystem(
      i18nSystemLanguage())] + ')']];
  I18N_LANGUAGES.forEach(function (code) {
    options.push([code, I18N_LANGUAGE_NAMES[code]]);
  });
  return options;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    I18N_STORAGE_KEY: I18N_STORAGE_KEY,
    I18N_LANGUAGES: I18N_LANGUAGES,
    I18N_LANGUAGE_NAMES: I18N_LANGUAGE_NAMES,
    I18N_CORE: I18N_CORE, I18N_EN: I18N_EN,
    I18N_KEYS: I18N_KEYS, I18N_PATTERNS: I18N_PATTERNS,
    I18N_RULES: I18N_RULES, I18N_BY_DE: I18N_BY_DE,
    I18N_BY_KEY: I18N_BY_KEY,
    i18nNormalizeChoice: i18nNormalizeChoice,
    i18nResolveSystem: i18nResolveSystem,
    i18nResolve: i18nResolve,
    currentLanguage: currentLanguage,
    currentLanguageChoice: currentLanguageChoice,
    formatNumber: formatNumber, formatTemp: formatTemp,
    formatMm: formatMm, t: t, translateText: translateText,
    applyI18n: applyI18n, initI18n: initI18n,
    setLanguage: setLanguage, languageOptions: languageOptions
  };
}
