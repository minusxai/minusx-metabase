import { AppController } from "../base/appController";
import { getSqlQueryMetadata, memoizedGetCurrentProjectDatabaseSchema, runBackgroundHogqlQuery } from "./api";
import { PosthogAppState } from "./types";
import { BlankMessageContent } from "web/types"; 
import { getSqlErrorMessageFromDOM, getAndFormatOutputTable, waitForQueryExecution } from "./operations";
import { querySelectorMap } from "./querySelectorMap";
import { RPCs } from "web";
import expressionsMd from "./docs/expressions.md?raw";
import { getEventCommonProperties } from "./api";
import { escapeKeyboardCharacters } from "../common/utils";
export class PosthogController extends AppController<PosthogAppState> {
  async getTableSchemasById({ ids }: { ids: string[] }) {
    const actionContent: BlankMessageContent = { type: "BLANK" };
    // need to fetch schemas
    const dbSchema = await memoizedGetCurrentProjectDatabaseSchema();
    const tables = dbSchema
      .filter((table) => ids.includes(table.id))
      .map((table) => ({
        id: table.id,
        name: table.name,
        ...(table.type == "data_warehouse" ? { schema: table.schema?.name } : {}),
        columns: Object.values(table.fields).map((field) => ({
          name: field.name,
          type: field.type,
        })),
      }));
    const tableSchemasContent = JSON.stringify(tables);
    actionContent.content = tableSchemasContent;
    return actionContent;
  }

  async updateHogQLQueryAndExecute({ query }: { query: string }) {
    const actionContent: BlankMessageContent = {
      type: "BLANK",
    };
    // await this.uClick({ query: "hogql_query" });
    // // TODO: figure out a better way or some selector to wait on instead of 100 ms delays
    // await this.wait({ time: 100})
    // await RPCs.uSelectAllText(false);
    // await this.wait({ time: 100})
    // await RPCs.typeText(querySelectorMap["hogql_query"], sql);
    let escapedQuery = escapeKeyboardCharacters(query);
    // also add a {Backspace} after every newline in the query. actually forget it.
    // escapedQuery = escapedQuery.replace(/\n/g, '\n{Backspace}');
    await RPCs.setTextPosthog(querySelectorMap["hogql_query"], escapedQuery);
    // await RPCs.typeText(querySelectorMap["hogql_query"], "{Home}")
    // await this.wait({ time: 500})
    // await RPCs.typeText(querySelectorMap["hogql_query"], "{Backspace}{Backspace}{Backspace}{Backspace}")
    // await this.wait({ time: 100})
    // await RPCs.typeText(querySelectorMap["hogql_query"], "{Backspace}")
    // await RPCs.typeText(querySelectorMap["hogql_query"], "{Home} ")
    // await RPCs.uDblClick(querySelectorMap["hogql_query"]);
    // await this.wait({ time: 100})
    // await RPCs.uSelectAllText(true, ['cut']);

    // // Need some event to reset Monaco
    // let escapedQuery = escapeKeyboardCharacters(query);
    // await this.wait({ time: 100})
    // await RPCs.typeText(querySelectorMap["hogql_query"], escapedQuery)
    // do metadata request and check for errors
    const sqlQueryMetadata = await getSqlQueryMetadata(query);
    if (sqlQueryMetadata && sqlQueryMetadata.errors.length > 0) {
      // stringify all the errors as is
      const errorMessage = JSON.stringify(sqlQueryMetadata.errors);
      actionContent.content = errorMessage;
    } else {
      // no error, can run. need to wait for the run button to be enabled? todo
      await this.wait({ time: 500})
      await this.uClick({ query: "run_button" });
      await waitForQueryExecution(this.actionSignal);
      const sqlErrorMessage = await getSqlErrorMessageFromDOM();
      if (sqlErrorMessage) {
        actionContent.content = "Error: " + sqlErrorMessage;
      } else {
        // table output
        const tableOutput = await getAndFormatOutputTable();
        actionContent.content = tableOutput;
      }
    }
    return actionContent;
  }
  // NOTE(@arpit): adding this to default system prompt for now.
  // async getHogQLExpressionsDocumentation() {
  //   const actionContent: BlankMessageContent = {
  //     type: "BLANK",
  //   };
  //   actionContent.content = expressionsMd;
  //   return actionContent;
  // }

  // NOTE(@arpit): sometimes minusx calls this tool with a property name instead of event names;
  // we should probably have another tool to look for common properties?
  // eg. user asks for split on device; we don't know which event specifically has the device property
  // minusx should be able to look up for a property similar to 'device' and then just
  // write a query like 'select count(*), properties.$device_type from events' 
  async getEventCommonProperties({event_names}: {event_names: string[]}) {
    const actionContent: BlankMessageContent = {
      type: "BLANK",
    };
    const commonProperties = await getEventCommonProperties(event_names);
    if (commonProperties) {
      // omit id, is_seen_on_filtered_events, tags
      let results = commonProperties.results.map((result) => {
       const {id, is_seen_on_filtered_events, tags, ...rest} = result
       return rest
      })
      actionContent.content = JSON.stringify(results, null, 2);
    }
    return actionContent;
  }
  async runBackgroundHogqlQuery({query}: {query: string}) {
    const actionContent: BlankMessageContent = {
      type: "BLANK",
    };
    const {error, results} = await runBackgroundHogqlQuery(query);
    if (error) {
      actionContent.content = error;
    } else {
      // TODO(@arpit): add a better way to format results, probably markdown
      actionContent.content = JSON.stringify(results, null, 2).slice(0, 2000);
    }
    return actionContent;
  }
}
