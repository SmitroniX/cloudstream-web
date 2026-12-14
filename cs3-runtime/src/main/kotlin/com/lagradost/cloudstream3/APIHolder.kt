package com.lagradost.cloudstream3

import com.lagradost.cloudstream3.utils.ExtractorApi
import com.lagradost.cloudstream3.utils.extractorApis
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList

object APIHolder {
    val apis: MutableList<MainAPI> = CopyOnWriteArrayList()
    val allProviders: MutableList<MainAPI> = CopyOnWriteArrayList()
    val allExtractors: MutableList<ExtractorApi> = CopyOnWriteArrayList()

    internal val currentPluginScope = ThreadLocal<String?>()
    private val providersByPlugin = ConcurrentHashMap<String, MutableList<MainAPI>>()
    private val extractorsByPlugin = ConcurrentHashMap<String, MutableList<ExtractorApi>>()

    @Synchronized
    fun registerProvider(api: MainAPI, pluginId: String? = currentPluginScope.get()) {
        val owner = pluginId ?: api.sourcePlugin ?: "__global__"
        api.sourcePlugin = owner
        allProviders.removeAll { it.name == api.name && it.sourcePlugin == owner }
        apis.removeAll { it.name == api.name && it.sourcePlugin == owner }
        allProviders.add(api)
        apis.add(api)
        providersByPlugin.computeIfAbsent(owner) { mutableListOf() }.apply {
            removeAll { it.name == api.name }
            add(api)
        }
    }

    @Synchronized
    fun registerExtractor(extractor: ExtractorApi, pluginId: String? = currentPluginScope.get()) {
        val owner = pluginId ?: "__global__"
        if (!allExtractors.contains(extractor)) allExtractors.add(extractor)
        if (!extractorApis.contains(extractor)) extractorApis.add(extractor)
        extractorsByPlugin.computeIfAbsent(owner) { mutableListOf() }.add(extractor)
    }

    @Synchronized
    fun unregisterPlugin(pluginId: String) {
        val provs = providersByPlugin.remove(pluginId).orEmpty()
        allProviders.removeAll(provs.toSet())
        apis.removeAll(provs.toSet())
        allProviders.removeAll { it.sourcePlugin == pluginId }
        apis.removeAll { it.sourcePlugin == pluginId }

        val exts = extractorsByPlugin.remove(pluginId).orEmpty()
        allExtractors.removeAll(exts.toSet())
        extractorApis.removeAll(exts.toSet())
    }

    fun getProvidersForPlugin(pluginId: String): List<MainAPI> {
        return providersByPlugin[pluginId]?.toList()
            ?: allProviders.filter { it.sourcePlugin == pluginId }
    }

    fun getExtractorsForPlugin(pluginId: String): List<ExtractorApi> {
        return extractorsByPlugin[pluginId]?.toList() ?: emptyList()
    }

    fun getApiFromNameNull(apiName: String?): MainAPI? {
        if (apiName.isNullOrBlank()) return null
        return allProviders.firstOrNull { it.name == apiName }
            ?: allProviders.firstOrNull { it.name.equals(apiName, ignoreCase = true) }
    }

    fun getApiFromName(apiName: String): MainAPI {
        return getApiFromNameNull(apiName)
            ?: throw ErrorLoadingException("Provider not found: $apiName")
    }

    fun initAll() {}

    @Synchronized
    fun clearAll() {
        allProviders.clear()
        apis.clear()
        allExtractors.clear()
        extractorApis.clear()
        providersByPlugin.clear()
        extractorsByPlugin.clear()
    }
}
